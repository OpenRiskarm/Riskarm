import { z } from "zod";
import { reportLayoutValues } from "../enums";
import { versionSchema } from "./fields";

/** ドメイン報告書の設定の上限。画面のフォームと API の検証で共用する */
export const REPORT_CONFIG_LIMITS = {
  author: 200,
  textSections: 20,
  textTitle: 200,
  textBody: 20_000,
  /** 構成の JSON の合計のバイト数。D1 の行の上限（2MB）とドメインの読み込みの量を抑える */
  sectionsBytes: 500_000,
} as const;

const BUILTIN_SECTION_KINDS = ["summary", "findings", "appendix"] as const;

export const REPORT_SECTION_LABELS = {
  summary: "概要",
  findings: "指摘事項",
  appendix: "付録",
  text: "文章",
} as const;

export const reportTextSectionSchema = z.object({
  kind: z.literal("text"),
  title: z
    .string()
    .trim()
    .min(1, "題名を入力してください")
    .max(
      REPORT_CONFIG_LIMITS.textTitle,
      `題名は${REPORT_CONFIG_LIMITS.textTitle}文字以内で入力してください`,
    ),
  body: z
    .string()
    .max(
      REPORT_CONFIG_LIMITS.textBody,
      `本文は${REPORT_CONFIG_LIMITS.textBody}文字以内で入力してください`,
    ),
  pageBreakBefore: z.boolean(),
});

export const reportSectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("summary") }),
  z.object({ kind: z.literal("findings") }),
  z.object({
    kind: z.literal("appendix"),
    enabled: z.boolean(),
    /** 指摘の遷移フロー名と付録の遷移フローの節を載せるか。付録の有無とは別に決める */
    flows: z.boolean().default(false),
  }),
  reportTextSectionSchema,
]);

export type ReportSection = z.infer<typeof reportSectionSchema>;
/** 保存済みの JSON の形。項目の追加前に保存した構成は、追加した項目を持たない */
export type StoredReportSection = z.input<typeof reportSectionSchema>;
export type ReportTextSection = z.infer<typeof reportTextSectionSchema>;

/** 報告書の構成。組み込みのセクションは並べ替えだけができ、ちょうど 1 つずつ置く */
export const reportSectionsSchema = z
  .array(reportSectionSchema)
  .max(
    BUILTIN_SECTION_KINDS.length + REPORT_CONFIG_LIMITS.textSections,
    `文章は${REPORT_CONFIG_LIMITS.textSections}件まで追加できます`,
  )
  .superRefine((sections, ctx) => {
    if (
      new TextEncoder().encode(JSON.stringify(sections)).length > REPORT_CONFIG_LIMITS.sectionsBytes
    ) {
      ctx.addIssue({ code: "custom", message: "文章の合計が長すぎます。本文を短くしてください" });
    }
    for (const kind of BUILTIN_SECTION_KINDS) {
      const count = sections.filter((section) => section.kind === kind).length;
      if (count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `${REPORT_SECTION_LABELS[kind]}はちょうど 1 つ必要です（${count} 件あります）`,
        });
      }
    }
  });

export const DEFAULT_REPORT_SECTIONS: ReportSection[] = [
  { kind: "summary" },
  { kind: "findings" },
  { kind: "appendix", enabled: true, flows: false },
];

/** 画面のフォームが入力する項目。更新は version を加える */
export const reportConfigInputSchema = z.object({
  layout: z.enum(reportLayoutValues),
  /** null ならシステム設定の作成者を使う */
  author: z
    .string()
    .trim()
    .max(
      REPORT_CONFIG_LIMITS.author,
      `作成者は${REPORT_CONFIG_LIMITS.author}文字以内で入力してください`,
    )
    .nullable()
    .transform((value) => value || null),
  sections: reportSectionsSchema,
});

export const updateReportConfigSchema = reportConfigInputSchema.extend({ version: versionSchema });

export type ReportConfigInput = z.infer<typeof reportConfigInputSchema>;
export type UpdateReportConfigInput = z.infer<typeof updateReportConfigSchema>;

/** 報告書に使う構成。author はシステム設定の既定値で補ってある */
export const domainReportConfigSchema = z.object({
  layout: z.enum(reportLayoutValues),
  author: z.string(),
  sections: z.array(reportSectionSchema),
});

/** 設定画面に返す構成。author が null のときは defaultAuthor（システム設定の作成者）を使う */
export const reportConfigResponseSchema = domainReportConfigSchema.extend({
  author: z.string().nullable(),
  defaultAuthor: z.string(),
  version: z.number().int(),
});

export type ReportConfigResponse = z.infer<typeof reportConfigResponseSchema>;

/** 構成を保存していないドメインは既定の構成。保存済みの構成は、後から追加した項目に既定値を補う */
export const reportSectionsOrDefault = (
  sections: readonly StoredReportSection[] | null,
): ReportSection[] =>
  sections
    ? sections.map((section) =>
        section.kind === "appendix" ? { ...section, flows: section.flows ?? false } : section,
      )
    : DEFAULT_REPORT_SECTIONS;

/** 報告書に遷移フロー（指摘の遷移フロー名と付録の節）を載せるか */
export const reportIncludesFlows = (sections: readonly ReportSection[]): boolean =>
  sections.some((section) => section.kind === "appendix" && section.flows);
