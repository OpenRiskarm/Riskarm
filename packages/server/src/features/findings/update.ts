import {
  calculateRiskLevel,
  FINDING_FLOW_NOT_FOUND,
  FINDING_FLOWS_MAX,
  FINDING_FLOWS_TOO_MANY,
  FINDING_LOCATIONS_MAX,
  FINDING_LOCATIONS_TOO_MANY,
  FINDING_TEST_ITEM_NOT_FOUND,
  type FindingResponse,
  PerspectiveTarget,
  updateFindingSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingFlows, findingLocations, findings, findingTestItems } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { splitEndpointsOfOtherLocations } from "../authz/query";
import { recordRevision } from "../revisions/record";
import {
  checkFlowsToLink,
  insertFindingFlows,
  loadFlowsOfFinding,
  withTestItemFlows,
} from "./flow-links";
import {
  findLocationRefs,
  insertFindingLocations,
  loadLocationsOfFinding,
  toFindingLocations,
  toStoredLocations,
} from "./locations";
import {
  FINDING_NOT_FOUND,
  loadFindingDetail,
  loadFindingResponse,
  versionMatchCondition,
} from "./query";
import { findingIdParamSchema } from "./schema";
import {
  checkTestItemsToLink,
  insertFindingTestItems,
  linksDeletedDuringSave,
  withTestItemLocations,
} from "./test-item-links";

const factory = createFactory<AppEnv>();

export const updateFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  zValidator("json", updateFindingSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const data = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    const item = await loadFindingDetail(db, id, currentUser);
    if (!item) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    if (item.finding.assignedUserId !== currentUser.id && !currentUser.isAdmin) {
      return c.json({ error: "担当者または管理者のみがFindingを編集できます" }, 403);
    }

    const merged = {
      title: data.title ?? item.finding.title,
      notFound: data.notFound ?? item.finding.notFound,
      severity: data.severity ?? item.finding.severity,
      feasibility: data.feasibility ?? item.finding.feasibility,
      severityReason: data.severityReason ?? item.finding.severityReason,
      feasibilityReason: data.feasibilityReason ?? item.finding.feasibilityReason,
      description: data.description ?? item.finding.description,
      reproductionSteps: data.reproductionSteps ?? item.finding.reproductionSteps,
      solutions: data.solutions ?? item.finding.solutions,
      otherRemarks: data.otherRemarks ?? item.finding.otherRemarks,
      references: data.references ?? item.finding.references,
    };

    const testItemCheck = data.testItemIds
      ? await checkTestItemsToLink(db, item.finding.domainId, data.testItemIds, id)
      : { newlyLinked: [] };
    if ("missingIds" in testItemCheck) {
      return c.json(
        { error: FINDING_TEST_ITEM_NOT_FOUND, testItemIds: testItemCheck.missingIds },
        400,
      );
    }
    // 発生箇所を省略したときだけ、新しく紐づけた項目のエンドポイントを今の発生箇所に加える。
    // 指定した発生箇所はそのまま保存する（画面は診断項目を選んだときに加えている）
    const { newlyLinked } = testItemCheck;
    const newlyLinkedIds = new Set(newlyLinked.map((linked) => linked.id));
    const linksTarget = (target: PerspectiveTarget) =>
      newlyLinked.some((linked) => linked.target === target);
    // 発生箇所と遷移フローは同じ id で引けるので、並列に読む
    const [savedLocations, savedFlows] = await Promise.all([
      data.locations === undefined && linksTarget(PerspectiveTarget.ENDPOINT)
        ? loadLocationsOfFinding(db, id)
        : undefined,
      data.flowIds === undefined && linksTarget(PerspectiveTarget.FLOW)
        ? loadFlowsOfFinding(db, id)
        : undefined,
    ]);
    const currentLocations = savedLocations?.map(({ endpointId, parameter, role }) => ({
      endpointId,
      parameter,
      roleId: role?.id ?? null,
      target: role?.target ?? "OWN",
    }));
    const withAdded = currentLocations && withTestItemLocations(currentLocations, newlyLinked);
    // 加えるものが無ければ、省略した発生箇所は書き換えない
    const locations = data.locations ?? (withAdded !== currentLocations ? withAdded : undefined);
    if (locations && locations.length > FINDING_LOCATIONS_MAX) {
      return c.json({ error: FINDING_LOCATIONS_TOO_MANY }, 400);
    }

    // 遷移フローも同じく、省略したときだけ新しく紐づけた項目の遷移フローを今の紐づけに加える
    const currentFlowIds = savedFlows?.map((flow) => flow.id);
    const withAddedFlows = currentFlowIds && withTestItemFlows(currentFlowIds, newlyLinked);
    const flowIds =
      data.flowIds ?? (withAddedFlows !== currentFlowIds ? withAddedFlows : undefined);
    if (flowIds && flowIds.length > FINDING_FLOWS_MAX) {
      return c.json({ error: FINDING_FLOWS_TOO_MANY }, 400);
    }

    const [locationRefs, flowCheck] = await Promise.all([
      locations ? findLocationRefs(db, item.finding.domainId, locations, id) : undefined,
      flowIds ? checkFlowsToLink(db, item.finding.domainId, flowIds, id) : undefined,
    ]);
    if (locationRefs && "error" in locationRefs) {
      return c.json({ error: locationRefs.error }, 400);
    }
    if (flowCheck && "missingIds" in flowCheck) {
      return c.json({ error: FINDING_FLOW_NOT_FOUND, flowIds: flowCheck.missingIds }, 400);
    }

    const riskLevel = calculateRiskLevel(merged.severity, merged.feasibility);
    const now = new Date().toISOString();

    const updateCondition = versionMatchCondition(id, data.version, currentUser);

    const updateFinding = db
      .update(findings)
      .set({
        ...merged,
        riskLevel,
        version: data.version + 1,
        updatedAt: now,
      })
      .where(updateCondition)
      .returning();

    // 発生箇所と紐づけの置き換えも version 一致を条件にする。Finding の UPDATE を最後に置くので、
    // 同じ batch（トランザクション）の前の文が見る version は、この更新の成否と一致する
    const versionMatches = sql`EXISTS (SELECT 1 FROM ${findings} WHERE ${updateCondition})`;
    // 紐づけの置き換えより前に、変更前のバージョンを残す
    const statements: BatchItem<"sqlite">[] = [
      recordRevision(db, {
        entity: "finding",
        where: updateCondition,
        next: {
          ...merged,
          locations: locations && toStoredLocations(locations),
          testItemIds: data.testItemIds?.toSorted((a, b) => a - b),
          flowIds,
        },
        userId: currentUser.id,
        now,
      }),
    ];
    if (locations) {
      statements.push(
        db.delete(findingLocations).where(and(eq(findingLocations.findingId, id), versionMatches)),
        insertFindingLocations(db, id, locations, versionMatches),
        splitEndpointsOfOtherLocations(db, sql`finding_locations.finding_id = ${id}`),
      );
    }
    if (data.testItemIds) {
      statements.push(
        db.delete(findingTestItems).where(and(eq(findingTestItems.findingId, id), versionMatches)),
        insertFindingTestItems(db, id, data.testItemIds, {
          alreadyLinkedIds: data.testItemIds.filter(
            (testItemId) => !newlyLinkedIds.has(testItemId),
          ),
          condition: versionMatches,
        }),
      );
    }
    if (flowIds && flowCheck) {
      statements.push(
        db.delete(findingFlows).where(and(eq(findingFlows.findingId, id), versionMatches)),
        insertFindingFlows(db, id, flowIds, {
          alreadyLinkedIds: flowCheck.alreadyLinkedIds,
          condition: versionMatches,
        }),
      );
    }
    statements.push(updateFinding);
    let results: unknown[];
    try {
      results = await runBatch(db, statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
    } catch (error) {
      return c.json(
        await linksDeletedDuringSave(db, error, {
          domainId: item.finding.domainId,
          testItemIds: data.testItemIds ?? [],
          flowIds: flowIds ?? [],
          findingId: id,
        }),
        400,
      );
    }
    const [updated] = results.at(-1) as (typeof findings.$inferSelect)[];

    if (!updated) {
      return c.json(VERSION_CONFLICT, 409);
    }
    notify(c, {
      kind: "finding.updated",
      actor: actorName(c),
      finding: { id: updated.id, title: updated.title },
    });

    const response = await loadFindingResponse(
      db,
      { ...item, finding: updated },
      locations && locationRefs
        ? toFindingLocations(locations, locationRefs, item.domain.url)
        : undefined,
    );

    return c.json<FindingResponse>(response, 200);
  },
);
