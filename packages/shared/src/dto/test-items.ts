import { z } from "zod";
import {
  findingStatusValues,
  perspectiveTargetValues,
  riskLevelValues,
  testProgressValues,
  testResultValues,
} from "../enums";
import { referenceSchema } from "../reference";
import { endpointSummarySchema } from "./endpoints";
import { uniqueIds, versionSchema } from "./fields";
import {
  assigneeFilterSchema,
  deletedFilterSchema,
  listQuerySchema,
  listResponseSchema,
  positiveId,
  textFilterSchema,
} from "./list";

const domainRefSchema = z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() });
const assigneeSchema = z.object({ id: z.number().int(), username: z.string() });

/** 対象はエンドポイントと遷移フローのどちらか一方。もう一方は null */
export const testItemResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  endpointId: z.number().int().nullable(),
  flowId: z.number().int().nullable(),
  perspectiveId: z.number().int(),
  progress: z.enum(testProgressValues),
  result: z.enum(testResultValues),
  assigneeUserId: z.number().int().nullable(),
  note: z.string(),
  /** note の楽観ロック用。progress / result / 担当の変更では進まない */
  version: z.number().int(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type TestItemResponse = z.infer<typeof testItemResponseSchema>;

/** 一覧には本文（note）を含めない */
export const testItemListItemSchema = testItemResponseSchema.omit({ note: true }).extend({
  domain: domainRefSchema,
  endpoint: endpointSummarySchema.omit({ id: true }).nullable(),
  flow: z.object({ name: z.string() }).nullable(),
  perspective: z.object({ title: z.string(), category: z.string(), sortOrder: z.number().int() }),
  assignee: assigneeSchema.nullable(),
});

export type TestItemListItem = z.infer<typeof testItemListItemSchema>;

export const testItemListResponseSchema = listResponseSchema(testItemListItemSchema);
export type TestItemListResponse = z.infer<typeof testItemListResponseSchema>;

export const testItemDetailResponseSchema = testItemResponseSchema.extend({
  domain: domainRefSchema,
  endpoint: endpointSummarySchema.extend({ deleted: z.boolean() }).nullable(),
  flow: z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() }).nullable(),
  perspective: z.object({
    id: z.number().int(),
    title: z.string(),
    category: z.string(),
    description: z.string(),
    procedure: z.string(),
    remediation: z.string(),
    references: z.array(referenceSchema),
    defaultTemplateId: z.number().int().nullable(),
    deleted: z.boolean(),
  }),
  assignee: assigneeSchema.nullable(),
  relatedFindings: z.array(
    z.object({
      id: z.number().int(),
      title: z.string(),
      status: z.enum(findingStatusValues),
      riskLevel: z.enum(riskLevelValues),
      notFound: z.boolean(),
    }),
  ),
});

export type TestItemDetailResponse = z.infer<typeof testItemDetailResponseSchema>;

/**
 * マトリクスのセル。件数が多いため配列で返す: [testItemId, endpointId, perspectiveId, progress, result, assigneeUserId]。
 * 遷移フローの格子（flowCells）では2番目が flowId
 */
export const testMatrixCellSchema = z.tuple([
  z.number().int(),
  z.number().int(),
  z.number().int(),
  z.enum(testProgressValues),
  z.enum(testResultValues),
  z.number().int().nullable(),
]);

export type TestMatrixCell = z.infer<typeof testMatrixCellSchema>;

const matrixPerspectiveSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  category: z.string(),
  sortOrder: z.number().int(),
});

/**
 * エンドポイント × 診断観点と、遷移フロー × 診断観点の2つの格子。
 * 行の ID が衝突しないよう、遷移フローの格子は別の配列で返す
 */
export const testMatrixResponseSchema = z.object({
  endpoints: z.array(endpointSummarySchema),
  /** エンドポイントの診断項目で使われている診断観点 */
  perspectives: z.array(matrixPerspectiveSchema),
  cells: z.array(testMatrixCellSchema),
  flows: z.array(z.object({ id: z.number().int(), name: z.string() })),
  /** 遷移フローの診断項目で使われている診断観点 */
  flowPerspectives: z.array(matrixPerspectiveSchema),
  flowCells: z.array(testMatrixCellSchema),
});

export type TestMatrixResponse = z.infer<typeof testMatrixResponseSchema>;

/**
 * 追加で作らなかった組み合わせの理由。
 * exists: 作成済み / deleted: 削除済みの項目がある（復元で戻す） / method: 診断観点の対象メソッドに合わない
 */
export const testItemSkipReasonValues = ["exists", "deleted", "method"] as const;
export type TestItemSkipReason = (typeof testItemSkipReasonValues)[number];

/**
 * 1回の作成で作る組み合わせ（エンドポイント数 × 診断観点数）の上限。
 * 1行の作成でテーブルと索引3つ（対象の種類に応じた一意索引の一方、ドメインの索引、担当者の索引）に書き込むため、
 * 2000件で約8000行の書き込みになる。
 * D1 Free プランの1日の書き込み上限（100,000行）の1割未満に収まり、
 * マトリクスの想定規模（数百エンドポイント × 数十診断観点）を数回に分けて作成できる。
 */
export const MAX_EXPAND_PAIRS = 2000;

/** created のセルの2番目は、遷移フローの追加では flowId */
export const testItemExpandResponseSchema = z.object({
  created: z.array(testMatrixCellSchema),
  skipped: z.array(
    z.union([
      z.object({
        endpointId: z.number().int(),
        perspectiveId: z.number().int(),
        reason: z.enum(testItemSkipReasonValues),
      }),
      z.object({
        flowId: z.number().int(),
        perspectiveId: z.number().int(),
        reason: z.enum(testItemSkipReasonValues).exclude(["method"]),
      }),
    ]),
  ),
});

export type TestItemExpandResponse = z.infer<typeof testItemExpandResponseSchema>;

export const testItemBulkUpdateResponseSchema = z.object({
  updatedIds: z.array(z.number().int()),
});
export type TestItemBulkUpdateResponse = z.infer<typeof testItemBulkUpdateResponseSchema>;

const testItemFilters = {
  progress: z.enum(testProgressValues).optional(),
  result: z.enum(testResultValues).optional(),
  endpointId: positiveId("endpointId").optional(),
  flowId: positiveId("flowId").optional(),
  /** 対象の種類。ENDPOINT はエンドポイントの項目だけ、FLOW は遷移フローの項目だけ */
  target: z.enum(perspectiveTargetValues).optional(),
  perspectiveId: positiveId("perspectiveId").optional(),
};

const testItemSortKeys = [
  "endpoint",
  "perspective",
  "progress",
  "result",
  "assignee",
  "updatedAt",
] as const;

export const listDomainTestItemsQuerySchema = listQuerySchema(testItemSortKeys).extend({
  ...testItemFilters,
  /** 担当者名の部分一致。候補から選んだ担当者は assigneeUserId で送る */
  assignee: textFilterSchema,
  assigneeUserId: assigneeFilterSchema,
  ...deletedFilterSchema.shape,
});

/**
 * 担当診断項目は複数のドメインにまたがるので、ドメイン名でも並べられる。
 * 選択肢を作れないドメイン・エンドポイント・診断観点は、名前・パス・タイトルの文字で検索する
 */
export const listUserTestItemsQuerySchema = listQuerySchema([...testItemSortKeys, "domain"]).extend(
  {
    ...testItemFilters,
    domain: textFilterSchema,
    /** 候補から選んだドメイン（完全一致） */
    domainId: positiveId("domainId").optional(),
    /** エンドポイントのメソッド・パスか、遷移フローの名前 */
    endpoint: textFilterSchema,
    perspective: textFilterSchema,
  },
);

/** 対象はエンドポイント（endpointIds）か遷移フロー（flowIds）のどちらか一方 */
export const expandTestItemsSchema = z
  .object({
    endpointIds: uniqueIds("endpointIds", MAX_EXPAND_PAIRS).optional(),
    flowIds: uniqueIds("flowIds", MAX_EXPAND_PAIRS).optional(),
    perspectiveIds: uniqueIds("perspectiveIds", MAX_EXPAND_PAIRS),
  })
  .refine(
    ({ endpointIds, flowIds }) => (endpointIds === undefined) !== (flowIds === undefined),
    "endpointIds と flowIds のどちらか一方を指定してください",
  )
  .refine(
    ({ endpointIds, flowIds, perspectiveIds }) =>
      (endpointIds ?? flowIds ?? []).length * perspectiveIds.length <= MAX_EXPAND_PAIRS,
    `一度に作成できる組み合わせは${MAX_EXPAND_PAIRS}件までです。対象か診断観点を分けて作成してください`,
  );

/** 一括変更の上限。作成の上限と揃え、1回の作成で作った項目をまとめて変えられるようにする */
export const MAX_BULK_TEST_ITEMS = MAX_EXPAND_PAIRS;

/** 省略した項目は現在値を保つ。assigneeUserId の null は担当を外す */
export const bulkUpdateTestItemsSchema = z
  .object({
    testItemIds: uniqueIds("testItemIds", MAX_BULK_TEST_ITEMS),
    progress: z.enum(testProgressValues).optional(),
    result: z.enum(testResultValues).optional(),
    assigneeUserId: z.number().int().positive().nullable().optional(),
  })
  .refine(
    ({ testItemIds, ...fields }) => Object.values(fields).some((value) => value !== undefined),
    "変更する項目を指定してください",
  );

/**
 * progress / result / 担当は後勝ち。note は version が一致したときだけ更新する。
 * 省略したフィールドは現在値を保つ。
 */
export const updateTestItemSchema = z
  .object({
    progress: z.enum(testProgressValues).optional(),
    result: z.enum(testResultValues).optional(),
    assigneeUserId: z.number().int().positive().nullable().optional(),
    note: z.string().max(100_000, "メモは100000文字以内で入力してください").optional(),
    version: versionSchema.optional(),
  })
  .refine(
    ({ version, ...fields }) => Object.values(fields).some((value) => value !== undefined),
    "更新する項目を指定してください",
  )
  .refine(
    ({ note, version }) => note === undefined || version !== undefined,
    "メモを更新するときは version を指定してください",
  );
