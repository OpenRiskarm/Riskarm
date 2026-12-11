import {
  calculateRiskLevel,
  type FindingLocation,
  type FlowListItem,
  referenceSchema,
  reportIncludesFlows,
} from "@riskarm/shared";
import type React from "react";
import { memo, useDeferredValue } from "react";
import { type Control, type DeepPartialSkipArrayKey, useWatch } from "react-hook-form";
import { useDisplaySettingsQuery } from "../../../shared/hooks/use-display-settings";
import type { useRoleChoiceOptions } from "../../authz/use-authz";
import { useDomainQuery } from "../../domains/use-domains";
import type { useEndpointChoiceOptions } from "../../endpoints/use-endpoints";
import { FindingReportBlock } from "../../reports/components/finding-report-block";
import type { ReportFinding } from "../../reports/types";
import { useReportConfigQuery } from "../../reports/use-reports";
import type { Finding } from "../api";
import { type FindingFormData, type FindingFormInput, fromLocationRows } from "../schema";

interface FindingFormPreviewProps {
  control: Control<FindingFormInput, unknown, FindingFormData>;
  domainId: number;
  initialData?: Finding;
  endpointOptions: ReturnType<typeof useEndpointChoiceOptions>;
  roleOptions: ReturnType<typeof useRoleChoiceOptions>;
  /** ドメインの遷移フロー（削除されていないもの） */
  flows: readonly FlowListItem[] | undefined;
}

/**
 * 保存前の入力を報告書の 1 件の紙面で示す（プレビューのパネルの中身）。入力に合わせて描き直す。
 * Markdown の変換は重いので、打鍵の間は前の紙面を残して後から描き直す
 */
export const FindingFormPreview: React.FC<FindingFormPreviewProps> = ({
  control,
  domainId,
  initialData,
  endpointOptions,
  roleOptions,
  flows,
}) => {
  const values = useDeferredValue(useWatch({ control }));
  const notFoundPrefix = useDisplaySettingsQuery().data?.notFoundPrefix ?? "";
  const domainUrl = useDomainQuery(domainId).data?.url;
  // 報告書の構成が遷移フローを含めるときだけ出す。読み込み中と失敗時は出さず、後から現れる紙面の揺れを避ける
  const reportSections = useReportConfigQuery(domainId).data?.sections;
  const includeFlows = reportSections ? reportIncludesFlows(reportSections) : false;

  return (
    <PreviewSheet
      values={values}
      domainId={domainId}
      domainUrl={domainUrl}
      notFoundPrefix={notFoundPrefix}
      initialData={initialData}
      endpoints={endpointOptions.optionsQuery.data}
      roles={roleOptions.rolesQuery.data}
      flows={flows}
      includeFlows={includeFlows}
    />
  );
};

interface PreviewSheetProps {
  values: DeepPartialSkipArrayKey<FindingFormInput>;
  domainId: number;
  domainUrl: string | undefined;
  notFoundPrefix: string;
  initialData: Finding | undefined;
  endpoints: ReturnType<typeof useEndpointChoiceOptions>["optionsQuery"]["data"];
  roles: ReturnType<typeof useRoleChoiceOptions>["rolesQuery"]["data"];
  flows: readonly FlowListItem[] | undefined;
  includeFlows: boolean;
}

/**
 * 紙面の本体。打鍵のたびの描画では前の入力（useDeferredValue の値）を受け取るので、memo で描き直しを省き、
 * 入力が落ち着いてからの描画で新しい入力の紙面を描く
 */
const PreviewSheet = memo<PreviewSheetProps>(function PreviewSheet({
  values,
  domainId,
  domainUrl,
  notFoundPrefix,
  initialData,
  endpoints,
  roles,
  flows,
  includeFlows,
}) {
  const severity = values.severity ?? "その他";
  const feasibility = values.feasibility ?? "不可";

  // 保存済みの発生箇所はオリジンを補ってあり、削除済みのエンドポイントとロールも名前を持つ
  const saved = initialData?.locations ?? [];
  const toReportLocation = ({
    endpointId,
    parameter,
    roleId,
    target,
  }: ReturnType<typeof fromLocationRows>[number]): FindingLocation[] => {
    const option = endpoints?.find((o) => o.id === endpointId);
    const savedLocation = saved.find((l) => l.endpointId === endpointId);
    const endpoint = option ?? savedLocation;
    if (!endpoint) return [];
    const role =
      roleId === null
        ? null
        : (roles?.find((r) => r.id === roleId) ??
          saved.find((l) => l.role?.id === roleId)?.role ??
          null);
    return [
      {
        endpointId,
        method: endpoint.method,
        // 選択肢のオリジンが空のときは、サーバーと同じくドメインの URL のオリジンで補う
        origin: endpoint.origin || (domainUrl ? URL.parse(domainUrl)?.origin : undefined) || "",
        path: endpoint.path,
        parameter: parameter ?? "",
        role: role && { id: role.id, name: role.name, target },
      },
    ];
  };

  const finding: ReportFinding = {
    id: initialData?.id ?? 0,
    title: values.title ?? "",
    domainId,
    assignedUserId: null,
    reviewerUserId: null,
    status: initialData?.status ?? "NOT_STARTED",
    notFound: values.notFound ?? false,
    severity,
    feasibility,
    riskLevel: calculateRiskLevel(severity, feasibility),
    severityReason: values.severityReason ?? "",
    feasibilityReason: values.feasibilityReason ?? "",
    locations: fromLocationRows(
      (values.locations ?? []).map((row) => ({
        endpointId: row?.endpointId ?? "",
        roleId: row?.roleId ?? "",
        parameter: row?.parameter ?? "",
      })),
    ).flatMap(toReportLocation),
    // 削除された遷移フローは保存済みの名前を使う。読み込み中に名前の分からないものは出さない
    flows: (includeFlows ? (values.flowIds ?? []) : []).flatMap((flowId) => {
      const flow =
        flows?.find((f) => f.id === flowId) ?? initialData?.flows.find((f) => f.id === flowId);
      return flow ? [{ id: flow.id, name: flow.name }] : [];
    }),
    description: values.description ?? "",
    reproductionSteps: (values.reproductionSteps ?? []).map((step) => step?.value ?? ""),
    solutions: values.solutions ?? "",
    otherRemarks: values.otherRemarks ?? "",
    // 入力途中の行（空の行、URL の形が誤っている行）は保存のときに欄のエラーで知らせるので、ここでは出さない
    references: (values.references ?? []).flatMap((row) => {
      const parsed = referenceSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    }),
  };

  return (
    <div data-theme="light" className="report-sheet report-form-preview">
      {/* パネルの見出し（h2）の下に置く */}
      <FindingReportBlock
        finding={finding}
        index={1}
        notFoundPrefix={notFoundPrefix}
        headingLevel={3}
      />
    </div>
  );
});
