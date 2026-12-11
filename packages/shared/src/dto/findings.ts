import { z } from "zod";
import {
  AuthzTarget,
  authzTargetValues,
  Feasibility,
  feasibilityValues,
  findingStatusValues,
  PerspectiveTarget,
  riskLevelFilterValues,
  riskLevelValues,
  Severity,
  severityValues,
} from "../enums";
import { progressActionValues } from "../finding-workflow";
import { referenceSchema, referencesInputSchema } from "../reference";
import { type BulkDeleteResponse, type BulkRestoreResponse, MAX_BULK_ITEMS } from "./bulk";
import { endpointSummarySchema } from "./endpoints";
import { titleField, uniqueIds, versionSchema } from "./fields";
import {
  choiceFilterSchema,
  deletedFilterSchema,
  listQuerySchema,
  listResponseSchema,
  positiveId,
  textFilterSchema,
} from "./list";

export const FINDING_LOCATIONS_MAX = 100;
export const FINDING_LOCATIONS_TOO_MANY = `発生箇所は${FINDING_LOCATIONS_MAX}件まで登録できます`;

/** 発生箇所の入力。エンドポイントは Finding と同じドメインのもの（サーバで検証する） */
export const findingLocationInputSchema = z
  .object({
    endpointId: z.number().int().positive("endpointIdは正の整数である必要があります"),
    parameter: z.string().trim().max(255, "パラメータは255文字以内で入力してください").default(""),
    /** 認可マトリクスのセルに対応づけるときのロール。Finding と同じドメインのもの（サーバで検証する） */
    roleId: z
      .number()
      .int()
      .positive("roleIdは正の整数である必要があります")
      .nullable()
      .default(null),
    /** セルの対象。OTHER は分割したエンドポイントだけ（サーバで検証する）。ロールが無いときは使わない */
    target: z.enum(authzTargetValues).default(AuthzTarget.OWN),
  })
  .refine(({ roleId, target }) => target === AuthzTarget.OWN || roleId !== null, {
    message: "他の利用者のデータの発生箇所にはロールを指定してください",
    path: ["roleId"],
  });

export type FindingLocationInput = z.input<typeof findingLocationInputSchema>;

/** 発生箇所の重複を判定するキー。ロールが無い発生箇所は対象を区別しない */
export function findingLocationKey(location: {
  endpointId: number;
  parameter: string;
  roleId: number | null;
  target: AuthzTarget;
}): string {
  const { endpointId, parameter, roleId, target } = location;
  return JSON.stringify([endpointId, parameter, roleId, roleId === null ? null : target]);
}

export const findingLocationsInputSchema = z
  .array(findingLocationInputSchema)
  .max(FINDING_LOCATIONS_MAX, FINDING_LOCATIONS_TOO_MANY)
  .refine(
    (locations) => new Set(locations.map(findingLocationKey)).size === locations.length,
    "同じエンドポイント・パラメータ・ロールの発生箇所が重複しています",
  );

export const FINDING_TEST_ITEMS_MAX = 100;
export const FINDING_TEST_ITEM_NOT_FOUND = "紐づける診断項目が見つかりません";

/** FINDING_TEST_ITEM_NOT_FOUND の 400 の本文。testItemIds は紐づけられない項目 */
export const findingTestItemNotFoundSchema = z.object({
  error: z.literal(FINDING_TEST_ITEM_NOT_FOUND),
  testItemIds: z.array(z.number().int()),
});

/** 紐づける診断項目。Finding と同じドメインのもの（サーバで検証する） */
export const findingTestItemIdsInputSchema = z
  .array(z.number().int().positive("testItemIdsは正の整数である必要があります"))
  .max(FINDING_TEST_ITEMS_MAX, `診断項目は${FINDING_TEST_ITEMS_MAX}件まで紐づけられます`)
  .refine((ids) => new Set(ids).size === ids.length, "同じ診断項目が重複しています");

const findingTestItemFields = {
  id: z.number().int(),
  perspective: z.object({ id: z.number().int(), title: z.string() }),
  /** 診断項目か、その対象（エンドポイント・遷移フロー）が削除済み */
  deleted: z.boolean(),
};

/** 紐づいた診断項目。対象はエンドポイントか遷移フロー */
export const findingTestItemSchema = z.discriminatedUnion("target", [
  z.object({
    ...findingTestItemFields,
    target: z.literal(PerspectiveTarget.ENDPOINT),
    endpointId: z.number().int(),
    method: z.string(),
    path: z.string(),
  }),
  z.object({
    ...findingTestItemFields,
    target: z.literal(PerspectiveTarget.FLOW),
    flowId: z.number().int(),
    flowName: z.string(),
  }),
]);

export type FindingTestItem = z.infer<typeof findingTestItemSchema>;

export const FINDING_FLOWS_MAX = 100;
export const FINDING_FLOWS_TOO_MANY = `遷移フローは${FINDING_FLOWS_MAX}件まで紐づけられます`;
export const FINDING_FLOW_NOT_FOUND = "紐づける遷移フローが見つかりません";

/** FINDING_FLOW_NOT_FOUND の 400 の本文。flowIds は紐づけられない遷移フロー */
export const findingFlowNotFoundSchema = z.object({
  error: z.literal(FINDING_FLOW_NOT_FOUND),
  flowIds: z.array(z.number().int()),
});

/** 紐づける遷移フロー。Finding と同じドメインのもの（サーバで検証する）。並びは入力の順 */
export const findingFlowIdsInputSchema = z
  .array(z.number().int().positive("flowIdsは正の整数である必要があります"))
  .max(FINDING_FLOWS_MAX, FINDING_FLOWS_TOO_MANY)
  .refine((ids) => new Set(ids).size === ids.length, "同じ遷移フローが重複しています");

export const findingFlowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  deleted: z.boolean(),
});

export type FindingFlow = z.infer<typeof findingFlowSchema>;

/** 発生箇所の応答。origin が空のエンドポイントは、ドメインの URL のオリジンで補ってある */
export const findingLocationSchema = endpointSummarySchema.omit({ id: true }).extend({
  endpointId: z.number().int(),
  parameter: z.string(),
  role: z
    .object({ id: z.number().int(), name: z.string(), target: z.enum(authzTargetValues) })
    .nullable(),
});

export type FindingLocation = z.infer<typeof findingLocationSchema>;

const userRefSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  isAdmin: z.boolean(),
});

/** 報告書にも Finding の API にも共通する診断内容の本体 */
export const findingContentSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  domainId: z.number().int(),
  assignedUserId: z.number().int().nullable(),
  reviewerUserId: z.number().int().nullable(),
  status: z.enum(findingStatusValues),
  notFound: z.boolean(),
  severity: z.enum(severityValues),
  feasibility: z.enum(feasibilityValues),
  riskLevel: z.enum(riskLevelValues),
  severityReason: z.string(),
  feasibilityReason: z.string(),
  locations: z.array(findingLocationSchema),
  description: z.string(),
  reproductionSteps: z.array(z.string()),
  solutions: z.string(),
  otherRemarks: z.string(),
  references: z.array(referenceSchema),
});

export const findingResponseSchema = findingContentSchema.extend({
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  /** 診断観点の表示順、エンドポイントの順 */
  testItems: z.array(findingTestItemSchema),
  /** 紐づけた遷移フロー。紐づけた順 */
  flows: z.array(findingFlowSchema),
  domain: z
    .object({
      id: z.number().int(),
      name: z.string(),
      deleted: z.boolean(),
    })
    .optional(),
  assignedUser: userRefSchema.nullable().optional(),
  reviewerUser: userRefSchema.nullable().optional(),
});

export type FindingResponse = z.infer<typeof findingResponseSchema>;

/** 本文で参照できる Finding（同じドメインの削除されていないもの）。参照の候補と、表示する今のタイトルに使う */
export const findingOptionSchema = findingContentSchema.pick({
  id: true,
  title: true,
  notFound: true,
});

export type FindingOption = z.infer<typeof findingOptionSchema>;

/** 一覧の行。本文は含めない。発生箇所はドメイン別の一覧だけがメソッドとパスを返す */
export const findingListItemSchema = findingResponseSchema
  .pick({
    id: true,
    title: true,
    domainId: true,
    assignedUserId: true,
    reviewerUserId: true,
    status: true,
    notFound: true,
    severity: true,
    feasibility: true,
    riskLevel: true,
    createdAt: true,
    updatedAt: true,
    deleted: true,
    deletedAt: true,
  })
  .extend({
    domain: z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() }),
    assignedUser: userRefSchema.nullable(),
    reviewerUser: userRefSchema.nullable(),
    locations: z.array(endpointSummarySchema.pick({ method: true, path: true })).optional(),
  });

export type FindingListItem = z.infer<typeof findingListItemSchema>;

export const findingListResponseSchema = listResponseSchema(findingListItemSchema);
export type FindingListResponse = z.infer<typeof findingListResponseSchema>;

/** Finding 一覧（全体・ドメイン別・担当・レビュー）のソートキー */
export const findingSortKeys = [
  "id",
  "title",
  "domain",
  "riskLevel",
  "severity",
  "feasibility",
  "assignee",
  "reviewer",
  "status",
  "updatedAt",
  "deletedAt",
] as const;
export type FindingSortKey = (typeof findingSortKeys)[number];

/**
 * 全体・ドメイン別・担当・レビューの一覧のクエリ。表の列ごとの検索の条件を含む。
 * ドメイン・担当者・レビュアーは、候補から選ぶと id（完全一致）、文字を入れると名前の部分一致で送られる。
 * domain は削除済みのドメインのように候補に無いものも探せる
 */
export const findingListQuerySchema = listQuerySchema(findingSortKeys).extend({
  title: textFilterSchema,
  domain: textFilterSchema,
  domainId: positiveId("domainId").optional(),
  riskLevel: choiceFilterSchema(riskLevelFilterValues),
  severity: choiceFilterSchema(severityValues),
  feasibility: choiceFilterSchema(feasibilityValues),
  assignee: textFilterSchema,
  assigneeId: positiveId("assigneeId").optional(),
  reviewer: textFilterSchema,
  reviewerId: positiveId("reviewerId").optional(),
  status: choiceFilterSchema(findingStatusValues),
});
export type FindingListQuery = z.infer<typeof findingListQuerySchema>;

/** ドメイン別一覧は発生箇所（「メソッド パス」かパラメータ名）でも検索できる */
export const domainFindingListQuerySchema = findingListQuerySchema.extend({
  location: textFilterSchema,
});

/** 全体一覧は削除済み（管理者のみ）の一覧も返す */
export const listFindingsQuerySchema = findingListQuerySchema.extend(deletedFilterSchema.shape);

/**
 * Finding とテンプレートに共通する本文の入力項目。既定値を持たない。
 * 作成は {@link findingContentCreateFields}、更新は `.partial()` で各項目を省略可能にして使う
 */
export const findingContentInputFields = {
  title: titleField,
  notFound: z.boolean(),
  severity: z.enum(severityValues),
  feasibility: z.enum(feasibilityValues),
  severityReason: z.string(),
  feasibilityReason: z.string(),
  description: z.string(),
  reproductionSteps: z.array(z.string()),
  solutions: z.string(),
  otherRemarks: z.string(),
  references: referencesInputSchema,
};

/** 作成で省略した被害度と実現度の値。riskarm new の雛形も同じ値にする */
export const DEFAULT_SEVERITY = Severity.OTHER;
export const DEFAULT_FEASIBILITY = Feasibility.IMPOSSIBLE;

/**
 * 作成の既定値を付けた本文の入力項目。更新に使うと、省略した項目が既定値で上書きされて消えるため、
 * 更新には {@link findingContentInputFields} を使う
 */
export const findingContentCreateFields = {
  ...findingContentInputFields,
  notFound: findingContentInputFields.notFound.default(false),
  severity: findingContentInputFields.severity.default(DEFAULT_SEVERITY),
  feasibility: findingContentInputFields.feasibility.default(DEFAULT_FEASIBILITY),
  severityReason: findingContentInputFields.severityReason.default(""),
  feasibilityReason: findingContentInputFields.feasibilityReason.default(""),
  description: findingContentInputFields.description.default(""),
  reproductionSteps: findingContentInputFields.reproductionSteps.default([""]),
  solutions: findingContentInputFields.solutions.default(""),
  otherRemarks: findingContentInputFields.otherRemarks.default(""),
  references: findingContentInputFields.references.default([]),
};

// status は受け付けない。クライアント指定を使うと一般ユーザーが REVIEWED の Finding を直接作成でき、
// 状態機械と権限チェックを迂回できる。
export const createFindingSchema = z.object({
  ...findingContentCreateFields,
  /** 省略すると、紐づける診断項目のエンドポイントにロールの無い発生箇所を作る */
  locations: findingLocationsInputSchema.optional(),
  /** 紐づける診断項目 */
  testItemIds: findingTestItemIdsInputSchema.default([]),
  /** 省略すると、紐づける遷移フローの診断項目の遷移フローを紐づける */
  flowIds: findingFlowIdsInputSchema.optional(),
});

export type CreateFindingInput = z.infer<typeof createFindingSchema>;

/** 部分更新。省略したフィールドは現在値を保つ。testItemIds・flowIds を指定すると紐づけを置き換える */
export const updateFindingSchema = z
  .object({
    ...findingContentInputFields,
    locations: findingLocationsInputSchema,
    testItemIds: findingTestItemIdsInputSchema,
    flowIds: findingFlowIdsInputSchema,
  })
  .partial()
  .extend({ version: versionSchema });

export type UpdateFindingInput = z.infer<typeof updateFindingSchema>;

export const progressFindingSchema = z.object({
  action: z.enum(progressActionValues),
  version: versionSchema,
});
export type ProgressFindingInput = z.infer<typeof progressFindingSchema>;

export const assignFindingSchema = z.object({
  assignedUserId: z.number().int().positive().nullable(),
  version: versionSchema,
});
export type AssignFindingInput = z.infer<typeof assignFindingSchema>;

export const assignReviewerSchema = z.object({
  reviewerUserId: z.number().int().positive().nullable(),
  version: versionSchema,
});
export type AssignReviewerInput = z.infer<typeof assignReviewerSchema>;

/** 一括操作で一度に指定できる Finding の数 */
export const MAX_BULK_FINDINGS = MAX_BULK_ITEMS;

const bulkFindingIds = uniqueIds("findingIds", MAX_BULK_FINDINGS);

/** 一括の削除と復元。バージョンは受け取らず、変えた行のバージョンを 1 増やす */
export const bulkFindingIdsSchema = z.object({ findingIds: bulkFindingIds });
export type BulkFindingIdsInput = z.input<typeof bulkFindingIdsSchema>;

/** 担当者の一括変更。null は担当者を外す */
export const bulkAssignFindingsSchema = z.object({
  findingIds: bulkFindingIds,
  assignedUserId: z.number().int().positive().nullable(),
});
export type BulkAssignFindingsInput = z.input<typeof bulkAssignFindingsSchema>;

/** レビュアーの一括変更。null はレビュアーを外す */
export const bulkAssignReviewerSchema = z.object({
  findingIds: bulkFindingIds,
  reviewerUserId: z.number().int().positive().nullable(),
});
export type BulkAssignReviewerInput = z.input<typeof bulkAssignReviewerSchema>;

export type FindingBulkDeleteResponse = BulkDeleteResponse;
export type FindingBulkRestoreResponse = BulkRestoreResponse;

/** 担当者・レビュアーの一括変更で変えた行と、変更前の値（ユーザーの id。null は未割当）。id の昇順 */
export type FindingBulkAssignResponse = { changes: { id: number; previous: number | null }[] };
