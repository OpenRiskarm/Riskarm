import { z } from "zod";
import { reportLayoutValues } from "../enums";
import { domainResponseSchema } from "./domains";
import { findingResponseSchema } from "./findings";
import { reportSectionSchema } from "./report-config";
import { templateResponseSchema } from "./templates";

/** 更新履歴を残す対象 */
export const revisionEntityValues = ["finding", "template", "domain"] as const;
export type RevisionEntity = (typeof revisionEntityValues)[number];

/** Finding のバージョンの項目のうち、進捗・担当・削除の操作で変わるもの（編集画面に無い項目） */
export const findingWorkflowFields = [
  "status",
  "assignedUserId",
  "reviewerUserId",
  "deleted",
] as const;

/** バージョンを作ったユーザー。削除されたユーザーは null */
const revisionUserSchema = z.object({ id: z.number().int(), username: z.string() }).nullable();

export const revisionListItemSchema = z.object({
  /** 変更後のバージョン */
  version: z.number().int(),
  /** 変更前のバージョンから変わった項目のキー。Finding の紐づけは locations・testItemIds・flowIds */
  changedFields: z.array(z.string()),
  user: revisionUserSchema,
  createdAt: z.string(),
});
export type RevisionListItem = z.infer<typeof revisionListItemSchema>;

export const revisionListResponseSchema = z.object({
  currentVersion: z.number().int(),
  /** 組み立てられる最も古いバージョン。記録を始める前のバージョンは辿れない */
  oldestVersion: z.number().int(),
  /** 対象の作成日時。テンプレートは記録していないので null */
  createdAt: z.string().nullable(),
  /** 新しい順 */
  items: z.array(revisionListItemSchema),
});
export type RevisionListResponse = z.infer<typeof revisionListResponseSchema>;

/** Finding のバージョン。紐づけとユーザーは、削除済みのものも含めて表示用の形にしてある */
export const findingRevisionSnapshotSchema = findingResponseSchema
  .pick({
    title: true,
    notFound: true,
    severity: true,
    feasibility: true,
    severityReason: true,
    feasibilityReason: true,
    description: true,
    reproductionSteps: true,
    solutions: true,
    otherRemarks: true,
    references: true,
    locations: true,
    testItems: true,
    flows: true,
    status: true,
    assignedUserId: true,
    reviewerUserId: true,
    deleted: true,
  })
  .extend({ assignedUser: revisionUserSchema, reviewerUser: revisionUserSchema });
export type FindingRevisionSnapshot = z.infer<typeof findingRevisionSnapshotSchema>;

export const templateRevisionSnapshotSchema = templateResponseSchema.omit({
  id: true,
  riskLevel: true,
  deletedAt: true,
});
export type TemplateRevisionSnapshot = z.infer<typeof templateRevisionSnapshotSchema>;

/** ドメインのバージョン。報告書の設定の null は既定（作成者はシステム設定、構成は DEFAULT_REPORT_SECTIONS） */
export const domainRevisionSnapshotSchema = domainResponseSchema
  .pick({
    name: true,
    description: true,
    url: true,
    startDate: true,
    endDate: true,
    surveyItems: true,
    attributeIds: true,
    deleted: true,
  })
  .extend({
    reportLayout: z.enum(reportLayoutValues),
    reportAuthor: z.string().nullable(),
    reportSections: z.array(reportSectionSchema).nullable(),
  });
export type DomainRevisionSnapshot = z.infer<typeof domainRevisionSnapshotSchema>;

export const findingRevisionResponseSchema = z.object({
  version: z.number().int(),
  snapshot: findingRevisionSnapshotSchema,
});
export type FindingRevisionResponse = z.infer<typeof findingRevisionResponseSchema>;

export const templateRevisionResponseSchema = z.object({
  version: z.number().int(),
  snapshot: templateRevisionSnapshotSchema,
});
export type TemplateRevisionResponse = z.infer<typeof templateRevisionResponseSchema>;

export const domainRevisionResponseSchema = z.object({
  version: z.number().int(),
  snapshot: domainRevisionSnapshotSchema,
});
export type DomainRevisionResponse = z.infer<typeof domainRevisionResponseSchema>;
