import { z } from "zod";
import { VERSION_CONFLICT } from "../conflict";
import { normalizeEndpointPath, normalizeOrigin } from "../endpoint-path";
import { endpointSourceValues, parameterLocationValues } from "../enums";
import { importResultSchema, versionSchema } from "./fields";
import {
  assigneeFilterSchema,
  choiceFilterSchema,
  listQuerySchema,
  listResponseSchema,
  selectOptionSchema,
  textFilterSchema,
} from "./list";

/** HTTP メソッド。WebDAV などの拡張メソッドも受け付けるため、列挙にせずトークン形式で検証する */
export const httpMethodSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{1,20}$/, "HTTP メソッドは英字20文字以内で入力してください");

export const endpointParameterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "パラメータ名を入力してください")
    .max(255, "パラメータ名は255文字以内で入力してください"),
  in: z.enum(parameterLocationValues),
  required: z.boolean().default(false),
});

export type EndpointParameter = z.infer<typeof endpointParameterSchema>;

/** 空文字はドメインの URL を使う。それ以外は http(s) のオリジンに揃える */
const originField = z
  .string()
  .trim()
  .max(2048, "オリジンは2048文字以内で入力してください")
  .transform((value, ctx) => {
    if (value === "") return "";
    const origin = normalizeOrigin(value);
    if (origin === null) {
      ctx.addIssue({ code: "custom", message: "オリジンは http(s) の URL で入力してください" });
      return z.NEVER;
    }
    return origin;
  });

const pathField = z
  .string()
  .trim()
  .min(1, "パスを入力してください")
  .transform(normalizeEndpointPath)
  // 正規化で `/` や `{}` が増えるため、保存する値の長さで検証する
  .pipe(z.string().max(2048, "パスは2048文字以内で入力してください"));

/**
 * エンドポイントの入力項目。作成・インポートは既定値付きの {@link endpointInputSchema}、
 * 更新は各項目を省略可能にして使う。
 */
export const endpointFieldSchemas = {
  origin: originField,
  method: httpMethodSchema,
  path: pathField,
  description: z.string().max(10_000, "説明は10000文字以内で入力してください"),
  parameters: z.array(endpointParameterSchema).max(200, "パラメータは200個以内で入力してください"),
  /** null は未割当 */
  assigneeUserId: z.number().int().positive().nullable(),
};

export const endpointInputSchema = z.object({
  ...endpointFieldSchemas,
  origin: endpointFieldSchemas.origin.default(""),
  description: endpointFieldSchemas.description.default(""),
  parameters: endpointFieldSchemas.parameters.default([]),
  assigneeUserId: endpointFieldSchemas.assigneeUserId.default(null),
});

export type EndpointInput = z.input<typeof endpointInputSchema>;

/** インポートするファイルは担当者を持たない */
export const endpointImportItemSchema = endpointInputSchema.omit({ assigneeUserId: true }).extend({
  source: z.enum(endpointSourceValues),
});

/** インポートするファイルから読み取った1件（検証前） */
export type EndpointImportItemInput = z.input<typeof endpointImportItemSchema>;
export type EndpointImportItem = z.output<typeof endpointImportItemSchema>;

/**
 * 1回のインポートの上限件数。
 * 大きな OpenAPI 定義でも数百オペレーション程度に収まり、
 * Workers Free プランの CPU 時間（10ms）内で検証を終えられる件数にしている。
 */
export const MAX_IMPORT_ENDPOINTS = 1000;

export const importEndpointsSchema = z.object({
  endpoints: z
    .array(endpointImportItemSchema)
    .min(1, "インポートするエンドポイントがありません")
    .max(
      MAX_IMPORT_ENDPOINTS,
      `一度にインポートできるエンドポイントは${MAX_IMPORT_ENDPOINTS}件までです`,
    ),
});

/**
 * 重複判定のキー。DB の部分 unique インデックス (domainId, origin, method, path) と同じ組にする。
 * 値は正規化済み（スキーマを通した後）であること。
 */
export const endpointKey = (endpoint: { origin: string; method: string; path: string }): string =>
  `${endpoint.method} ${endpoint.origin} ${endpoint.path}`;

export const endpointResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  /** 空文字はドメインの URL を使う */
  origin: z.string(),
  method: z.string(),
  path: z.string(),
  description: z.string(),
  parameters: z.array(endpointParameterSchema),
  source: z.enum(endpointSourceValues),
  assigneeUserId: z.number().int().nullable(),
  version: z.number().int(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** マトリクスの行見出しに使う最小限の列 */
export const endpointSummarySchema = endpointResponseSchema.pick({
  id: true,
  method: true,
  origin: true,
  path: true,
});

export type EndpointSummary = z.infer<typeof endpointSummarySchema>;

/** 選択肢。インポートの重複判定にも使うのでキーの列を含める。split は認可マトリクスで他の利用者のデータの行に分けたか */
export const endpointOptionSchema = selectOptionSchema
  .extend(endpointSummarySchema.omit({ id: true }).shape)
  .extend({ split: z.boolean() });

export type EndpointOption = z.infer<typeof endpointOptionSchema>;

/** 選択肢と同じ表示名（空のオリジンをドメインの URL で補った完全な URL）を含む */
const labeledEndpointResponseSchema = endpointResponseSchema.extend({ label: z.string() });

/** 作成の応答。選択肢へその場で加えられるよう、表示名を含む */
export const endpointCreateResponseSchema = labeledEndpointResponseSchema;
export type EndpointCreateResponse = z.infer<typeof endpointCreateResponseSchema>;

export const endpointDetailResponseSchema = endpointResponseSchema.extend({
  domain: z.object({
    id: z.number().int(),
    name: z.string(),
    url: z.string(),
    deleted: z.boolean(),
  }),
});

export type EndpointDetailResponse = z.infer<typeof endpointDetailResponseSchema>;

/** 更新の応答。changedTestItems は診断項目へ担当者を反映したときに、変えた項目と変更前の担当者を返す */
export const endpointUpdateResponseSchema = endpointDetailResponseSchema.extend({
  changedTestItems: z
    .array(z.object({ id: z.number().int(), assigneeUserId: z.number().int().nullable() }))
    .optional(),
});

export type EndpointUpdateResponse = z.infer<typeof endpointUpdateResponseSchema>;

export const endpointListResponseSchema = listResponseSchema(labeledEndpointResponseSchema);
export type EndpointListResponse = z.infer<typeof endpointListResponseSchema>;

export const endpointImportResponseSchema = importResultSchema;

/** 更新の 409 の種類。応答の code に入れ、画面で表示と次の操作を分ける */
export const ENDPOINT_CONFLICT = {
  /** 同じメソッド・オリジン・パスの有効な行がある */
  DUPLICATE: "duplicate",
  /** 取得した後に他のユーザーが更新した（version が一致しない） */
  VERSION: VERSION_CONFLICT.code,
} as const;

export type EndpointImportResponse = z.infer<typeof endpointImportResponseSchema>;

export const listEndpointsQuerySchema = listQuerySchema([
  "path",
  "method",
  "origin",
  "createdAt",
  "updatedAt",
  "deletedAt",
]).extend({
  /** 管理者だけが指定できる。削除済みの行も有効な行と合わせて返す */
  deleted: z.enum(["include"]).optional(),
  method: z.preprocess((value) => (value === "" ? undefined : value), httpMethodSchema.optional()),
  path: textFilterSchema,
  description: textFilterSchema,
  origin: textFilterSchema,
  /** パラメータ名の部分一致 */
  parameters: textFilterSchema,
  source: choiceFilterSchema(endpointSourceValues),
  /** 担当者名の部分一致。候補から選んだ担当者は assigneeUserId で送る */
  assignee: textFilterSchema,
  assigneeUserId: assigneeFilterSchema,
});

/** D1 が1つの値として受け付ける文字列の上限。インポートするデータは JSON 1つにしてバインドする */
export const D1_MAX_VALUE_BYTES = 2_000_000;

/**
 * 部分更新。省略したフィールドは現在値を保つ。
 * applyAssigneeToTestItems が真なら、そのエンドポイントの有効な診断項目の担当者も assigneeUserId にする
 */
export const updateEndpointSchema = z
  .object(endpointFieldSchemas)
  .partial()
  .extend({ version: versionSchema, applyAssigneeToTestItems: z.boolean().optional() })
  .refine((value) => !value.applyAssigneeToTestItems || value.assigneeUserId !== undefined, {
    message: "診断項目へ反映するときは担当者を指定してください",
    path: ["assigneeUserId"],
  });
