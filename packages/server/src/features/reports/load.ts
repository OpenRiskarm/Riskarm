import {
  AuthzTarget,
  type DomainReportResponse,
  type FindingReportResponse,
  feasibilityValues,
  type ReportAppendix,
  type ReportDomain,
  reportIncludesFlows,
  reportSectionsOrDefault,
  riskLevelValues,
  severityValues,
  type TestMatrixResponse,
  type TestProgress,
  testProgressValues,
  todayInTokyo,
} from "@riskarm/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import { domains, findings } from "../../db/schema";
import { rankSql } from "../../shared/list-query";
import { loadAuthzMatrix } from "../authz/matrix";
import { domainAccessCondition } from "../domains/query";
import { domainOrigin, selectActiveEndpoints } from "../endpoints/query";
import { loadFindingFlows, loadFlowsOfFinding } from "../findings/flow-links";
import { loadFindingLocations, loadLocationsOfFinding } from "../findings/locations";
import { loadFlowSteps } from "../flows/query";
import { readSettings } from "../settings/helper";
import { loadTestMatrix } from "../test-items/matrix";
import { buildReportHeader, formatReportFinding } from "./helper";

type Db = AppEnv["Variables"]["db"];

/**
 * ドメインの報告書のデータ。閲覧できないとき（存在しない・非管理者に対する削除済み）は null。
 * JSON と PDF の両方がここを通るので、閲覧権限の判定は 1 か所にまとまる。
 * withAppendix が false なら、構成で付録が有効でも付録を読まない（脆弱性リストのように付録を使わない出力）
 */
export async function loadDomainReport(
  db: Db,
  user: SafeUser | undefined,
  domainId: number,
  { withAppendix = true }: { withAppendix?: boolean } = {},
): Promise<DomainReportResponse | null> {
  const [domain] = await db
    .select()
    .from(domains)
    .where(domainAccessCondition(domainId, user))
    .limit(1);

  if (!domain) {
    return null;
  }

  const sections = reportSectionsOrDefault(domain.reportSections);
  const appendixEnabled =
    withAppendix && sections.some((section) => section.kind === "appendix" && section.enabled);
  const includeFlows = reportIncludesFlows(sections);
  const reportedFindings = and(eq(findings.domainId, domainId), eq(findings.deleted, false));
  const [rawFindings, locations, findingFlows, setting, appendix] = await Promise.all([
    db
      .select()
      .from(findings)
      .where(reportedFindings)
      .orderBy(
        sql`CASE WHEN ${findings.notFound} THEN 1 ELSE 0 END ASC`,
        rankSql(findings.riskLevel, riskLevelValues),
        rankSql(findings.severity, severityValues),
        rankSql(findings.feasibility, feasibilityValues),
        asc(findings.id),
      ),
    loadFindingLocations(db, reportedFindings),
    includeFlows ? loadFindingFlows(db, reportedFindings) : new Map<number, never[]>(),
    readSettings(db),
    appendixEnabled ? loadReportAppendix(db, domainId, domain.url, includeFlows) : null,
  ]);
  const { title, settings } = buildReportHeader(domain, setting);

  const formattedDomain: ReportDomain = {
    id: domain.id,
    name: domain.name,
    description: domain.description,
    url: domain.url,
    startDate: domain.startDate,
    endDate: domain.endDate,
    surveyItems: domain.surveyItems,
  };

  return {
    title,
    domain: formattedDomain,
    findings: rawFindings.map((finding) =>
      formatReportFinding(
        finding,
        locations.get(finding.id) ?? [],
        findingFlows.get(finding.id) ?? [],
      ),
    ),
    settings,
    config: {
      layout: domain.reportLayout,
      author: domain.reportAuthor ?? setting.reportAuthor,
      sections,
    },
    // 作成日は表紙にだけ出す。ほかのレイアウトでは入れず、日付が変わっても PDF を作り直さない
    ...(domain.reportLayout === "cover" && { generatedOn: todayInTokyo() }),
    appendix,
  };
}

type ReportTestItem = ReportAppendix["testResults"][number]["items"][number];

/**
 * エンドポイントは1回だけ読み、診断項目と認可マトリクスの両方に渡す。
 * includeFlows が false なら遷移フローを読まず、付録の遷移フローを空にする
 */
async function loadReportAppendix(
  db: Db,
  domainId: number,
  domainUrl: string | null,
  includeFlows: boolean,
): Promise<ReportAppendix> {
  const activeEndpoints = selectActiveEndpoints(db, domainId);
  const testMatrixLoad = loadTestMatrix(db, domainId, activeEndpoints, {
    excludeDeletedPerspectives: true,
    includeFlows,
  });
  const [testMatrix, authzMatrix, stepsByFlow] = await Promise.all([
    testMatrixLoad,
    loadAuthzMatrix(db, domainId, activeEndpoints),
    // 遷移フローはマトリクスが読んだものを使い、読み直さない
    testMatrixLoad.then((matrix) =>
      loadFlowSteps(
        db,
        matrix.flows.map((flow) => flow.id),
        domainUrl,
      ),
    ),
  ]);

  const fallbackOrigin = domainOrigin(domainUrl);
  const splitIds = new Set(authzMatrix.splitEndpointIds);
  const endpointList = testMatrix.endpoints.map((endpoint) => ({
    ...endpoint,
    origin: endpoint.origin || fallbackOrigin,
  }));
  const itemsByEndpoint = groupTestResults(testMatrix.perspectives, testMatrix.cells);
  const itemsByFlow = groupTestResults(testMatrix.flowPerspectives, testMatrix.flowCells);

  return {
    scope: endpointList.map((endpoint) => ({
      ...endpoint,
      progressCounts: countProgress(itemsByEndpoint.get(endpoint.id) ?? []),
    })),
    testResults: endpointList.flatMap((endpoint) => {
      const items = itemsByEndpoint.get(endpoint.id);
      return items ? [{ endpointId: endpoint.id, items }] : [];
    }),
    flows: testMatrix.flows.map((flow) => ({
      ...flow,
      steps: stepsByFlow.get(flow.id) ?? [],
      items: itemsByFlow.get(flow.id) ?? [],
    })),
    authz: {
      roles: authzMatrix.roles.map(({ id, name }) => ({ id, name })),
      endpoints: endpointList,
      // 分割を解除したエンドポイントの他の利用者のデータは表に出ないので、付録を出すかの判定にも含めない
      cells: authzMatrix.cells.flatMap(({ endpointId, roleId, target, expected, actual }) =>
        target === AuthzTarget.OWN || splitIds.has(endpointId)
          ? [{ endpointId, roleId, target, expected, actual }]
          : [],
      ),
      splitEndpointIds: authzMatrix.splitEndpointIds,
    },
  };
}

/**
 * 格子のセルを、対象（エンドポイントか遷移フロー）ごとの結果にまとめる。
 * perspectives は診断観点の並び順で返るので、その順に各対象の項目を集める
 */
function groupTestResults(
  perspectives: TestMatrixResponse["perspectives"],
  cells: TestMatrixResponse["cells"],
): Map<number, ReportTestItem[]> {
  const cellsByPerspective = Map.groupBy(cells, ([, , perspectiveId]) => perspectiveId);
  const itemsByTarget = new Map<number, ReportTestItem[]>();
  for (const perspective of perspectives) {
    for (const [, targetId, , progress, result] of cellsByPerspective.get(perspective.id) ?? []) {
      const item = { perspectiveTitle: perspective.title, progress, result };
      const items = itemsByTarget.get(targetId);
      if (items) {
        items.push(item);
      } else {
        itemsByTarget.set(targetId, [item]);
      }
    }
  }
  return itemsByTarget;
}

function countProgress(items: ReportTestItem[]): Record<TestProgress, number> {
  const counts = Object.fromEntries(testProgressValues.map((progress) => [progress, 0])) as Record<
    TestProgress,
    number
  >;
  for (const { progress } of items) {
    counts[progress] += 1;
  }
  return counts;
}

/** 所見の報告書のデータ。所見か親ドメインが削除済みなら、管理者以外には null */
export async function loadFindingReport(
  db: Db,
  user: SafeUser | undefined,
  findingId: number,
): Promise<FindingReportResponse | null> {
  const [record] = await db
    .select({
      finding: findings,
      domain: {
        id: domains.id,
        name: domains.name,
        description: domains.description,
        url: domains.url,
        startDate: domains.startDate,
        endDate: domains.endDate,
        surveyItems: domains.surveyItems,
        deleted: domains.deleted,
        reportSections: domains.reportSections,
      },
    })
    .from(findings)
    .innerJoin(domains, eq(findings.domainId, domains.id))
    .where(eq(findings.id, findingId))
    .limit(1);

  if (!record) {
    return null;
  }

  const { finding, domain } = record;

  if ((finding.deleted || domain.deleted) && !user?.isAdmin) {
    return null;
  }

  const [setting, locations, flows] = await Promise.all([
    readSettings(db),
    loadLocationsOfFinding(db, finding.id),
    reportIncludesFlows(reportSectionsOrDefault(domain.reportSections))
      ? loadFlowsOfFinding(db, finding.id)
      : [],
  ]);
  const { title, settings } = buildReportHeader(domain, setting);

  return {
    title,
    finding: {
      ...formatReportFinding(finding, locations, flows),
      deleted: finding.deleted,
      domain: {
        id: domain.id,
        name: domain.name,
        description: domain.description,
        url: domain.url,
        startDate: domain.startDate,
        endDate: domain.endDate,
        surveyItems: domain.surveyItems,
      },
    },
    settings,
  };
}
