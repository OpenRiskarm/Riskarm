import { z } from "zod";
import { riskLevelValues, testProgressValues, testResultValues } from "../enums";
import { authzCellResponseSchema } from "./authz";
import { endpointSummarySchema } from "./endpoints";
import { findingContentSchema, findingFlowSchema } from "./findings";
import { flowStepSchema } from "./flows";
import { domainReportConfigSchema } from "./report-config";
import { reportHeaderSchema } from "./settings";

export const reportSettingSchema = reportHeaderSchema.extend({
  id: z.number().int(),
  reportTitle: z.string(),
  notFoundPrefix: z.string(),
});

export type ReportSetting = z.infer<typeof reportSettingSchema>;

export const reportDomainSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  url: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  surveyItems: z.array(z.string()),
});

export type ReportDomain = z.infer<typeof reportDomainSchema>;

/**
 * 報告書の Finding は version や論理削除といった運用カラムを持たない。
 * flows は紐づけた遷移フローの名前（紐づけた順）。発生箇所のエンドポイントと同じく、削除された遷移フローも載せる
 */
export const reportFindingItemSchema = findingContentSchema.extend({
  flows: z.array(findingFlowSchema.pick({ id: true, name: true })),
});

export type ReportFindingItem = z.infer<typeof reportFindingItemSchema>;

const reportTestResultSchema = z.object({
  perspectiveTitle: z.string(),
  progress: z.enum(testProgressValues),
  result: z.enum(testResultValues),
});

/**
 * 報告書の付録。削除済みのエンドポイント・診断観点・診断項目・ロールは含めない。
 * origin が空のエンドポイントは、ドメインの URL のオリジンで補ってある。
 */
export const reportAppendixSchema = z.object({
  /** 診断範囲。progressCounts は進捗ごとの診断項目数（0 件の進捗も含む） */
  scope: z.array(
    endpointSummarySchema.extend({
      progressCounts: z.record(z.enum(testProgressValues), z.number().int()),
    }),
  ),
  /** 診断項目のあるエンドポイントだけを、scope と同じ順に並べる。items は診断観点の並び順 */
  testResults: z.array(
    z.object({
      endpointId: z.number().int(),
      items: z.array(reportTestResultSchema),
    }),
  ),
  /**
   * 削除されていない遷移フロー（作成順）。steps は並び順で、ステップが指すエンドポイントとロールは削除済みでも載せる。
   * items は診断観点の並び順
   */
  flows: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      steps: z.array(flowStepSchema),
      items: z.array(reportTestResultSchema),
    }),
  ),
  /** セルの行が無い組み合わせは期待未設定・未確認 */
  authz: z.object({
    roles: z.array(z.object({ id: z.number().int(), name: z.string() })),
    endpoints: z.array(endpointSummarySchema),
    cells: z.array(
      authzCellResponseSchema.pick({
        endpointId: true,
        roleId: true,
        target: true,
        expected: true,
        actual: true,
      }),
    ),
    splitEndpointIds: z.array(z.number().int()),
  }),
});

export type ReportAppendix = z.infer<typeof reportAppendixSchema>;

export const domainReportResponseSchema = z.object({
  title: z.string(),
  domain: reportDomainSchema,
  findings: z.array(reportFindingItemSchema),
  settings: reportSettingSchema,
  config: domainReportConfigSchema,
  /** 作成日（YYYY-MM-DD）。表紙に出すレイアウトのときだけ入れる */
  generatedOn: z.string().optional(),
  /** 付録を無効にした構成では null */
  appendix: reportAppendixSchema.nullable(),
});

export type DomainReportResponse = z.infer<typeof domainReportResponseSchema>;

export const findingReportResponseSchema = z.object({
  title: z.string(),
  finding: reportFindingItemSchema.extend({
    domain: reportDomainSchema,
    /** 管理者は削除済みの Finding も見られる。プレビューで編集画面へリンクするかの判定に使う */
    deleted: z.boolean(),
  }),
  settings: reportSettingSchema,
});

export type FindingReportResponse = z.infer<typeof findingReportResponseSchema>;

/** 脆弱性リストの形式。basic は該当箇所と備考だけ、detailed は概要と再現手順も載せる */
export const vulnerabilityListColumnsValues = ["basic", "detailed"] as const;
export type VulnerabilityListColumns = (typeof vulnerabilityListColumnsValues)[number];

/** URL の columns の値を形式にする。未指定と知らない値は basic */
export const parseVulnerabilityListColumns = (value: string | null): VulnerabilityListColumns =>
  vulnerabilityListColumnsValues.find((columns) => columns === value) ?? "basic";

export const VULNERABILITY_LIST_COLUMNS_LABELS: Record<VulnerabilityListColumns, string> = {
  basic: "標準",
  detailed: "概要・再現手順付き",
};

/** 脆弱性リストの 1 行。検出された Finding の該当箇所ごとに 1 行（該当箇所が無ければ 1 行） */
export const vulnerabilityListRowSchema = z.object({
  /** 報告書の「検出された脆弱性一覧」と同じ番号。同じ Finding の行は同じ番号 */
  number: z.number().int(),
  name: z.string(),
  riskLevel: z.enum(riskLevelValues),
  path: z.string(),
  parameter: z.string(),
  /** Finding の説明の平文。同じ Finding の行は同じ値 */
  summary: z.string(),
  /** Finding の再現手順の平文。手順が 2 つ以上なら番号を付けて改行で区切る */
  reproductionSteps: z.string(),
  /** 該当箇所のロール名 */
  remarks: z.string(),
});

export type VulnerabilityListRow = z.infer<typeof vulnerabilityListRowSchema>;

export const vulnerabilityListResponseSchema = z.object({
  title: z.string(),
  settings: reportSettingSchema,
  /** どちらの形式でも、行はすべての項目を持つ。形式は表示と出力の列だけを変える */
  rows: z.array(vulnerabilityListRowSchema),
});

export type VulnerabilityListResponse = z.infer<typeof vulnerabilityListResponseSchema>;

/** 脆弱性リストの列の見出し。画面・Markdown・CSV で共用する。キーは行の項目の名前 */
const VULNERABILITY_LIST_COLUMN_LABELS = {
  number: "番号",
  name: "脆弱性名称",
  riskLevel: "危険度",
  path: "パス",
  parameter: "パラメータ名",
  summary: "概要",
  reproductionSteps: "再現手順",
  remarks: "備考",
} as const satisfies Record<keyof VulnerabilityListRow, string>;

export type VulnerabilityListColumnKey = keyof typeof VULNERABILITY_LIST_COLUMN_LABELS;

const VULNERABILITY_LIST_COLUMN_KEYS: Record<
  VulnerabilityListColumns,
  readonly VulnerabilityListColumnKey[]
> = {
  basic: ["number", "name", "riskLevel", "path", "parameter", "remarks"],
  detailed: [
    "number",
    "name",
    "riskLevel",
    "path",
    "parameter",
    "summary",
    "reproductionSteps",
    "remarks",
  ],
};

/** 形式の列。key は行の項目の名前で、画面で列ごとの見た目を決めるのに使う */
export const vulnerabilityListColumns = (columns: VulnerabilityListColumns) =>
  VULNERABILITY_LIST_COLUMN_KEYS[columns].map((key) => ({
    key,
    label: VULNERABILITY_LIST_COLUMN_LABELS[key],
  }));

export const vulnerabilityListCells = (
  row: VulnerabilityListRow,
  columns: VulnerabilityListColumns,
): string[] => VULNERABILITY_LIST_COLUMN_KEYS[columns].map((key) => String(row[key]));
