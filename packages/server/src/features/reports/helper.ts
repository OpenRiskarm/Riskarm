import {
  type FindingFlow,
  type FindingLocation,
  type RenderDomainContext,
  type ReportFindingItem,
  type ReportSetting,
  renderReportTitle,
  reportSettingSchema,
} from "@riskarm/shared";
import type { Setting } from "../../db/schema";
import type { findings } from "../../db/schema/findings";

type FindingRow = typeof findings.$inferSelect;

/** 報告書に出さない運用カラムを除き、発生箇所と遷移フローの名前を加える。JSON列は drizzle が配列のまま返す */
export function formatReportFinding(
  finding: FindingRow,
  locations: FindingLocation[],
  flows: readonly FindingFlow[],
): ReportFindingItem {
  const { createdAt, updatedAt, deleted, deletedAt, version, ...reportFields } = finding;
  return { ...reportFields, locations, flows: flows.map(({ id, name }) => ({ id, name })) };
}

/** 表紙のタイトルと設定。ドメインの報告書・所見の報告書で共通。報告書に使わない設定は含めない */
export function buildReportHeader(
  domain: RenderDomainContext,
  setting: Setting,
): { title: string; settings: ReportSetting } {
  return {
    title: renderReportTitle(setting.reportTitle, domain),
    settings: reportSettingSchema.parse(setting),
  };
}
