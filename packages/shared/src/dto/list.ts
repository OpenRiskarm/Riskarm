import { z } from "zod";

export const pageSizeOptions = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 50;

export const sortOrderValues = ["asc", "desc"] as const;
export type SortOrder = (typeof sortOrderValues)[number];

/**
 * ページング一覧の応答。`total` は条件に一致する総件数。
 *
 * @example
 * const endpointListResponseSchema = listResponseSchema(endpointResponseSchema);
 */
export function listResponseSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  });
}

export type ListResponse<T> = { items: T[]; total: number; page: number; pageSize: number };

/** 選択肢 API（`/options`）の1件。ページング一覧と分けて、id と表示名だけを返す */
export const selectOptionSchema = z.object({ id: z.number().int(), label: z.string() });
export type SelectOption = z.infer<typeof selectOptionSchema>;

/** パスやクエリの ID。文字列から数値にする */
export const positiveId = (name: string) =>
  z.coerce.number().int().positive(`${name}は正の整数である必要があります`);

/** 削除済みだけを返す一覧（管理者のみ）の指定 */
export const deletedFilterSchema = z.object({ deleted: z.enum(["only"]).optional() });

/**
 * 一覧 API に共通するクエリ（page, pageSize, sort, order, q）の検証スキーマ。
 * 一覧ごとの条件は `.extend()` で追加する。sort の既定値は `sortKeys` の先頭。
 *
 * @example
 * const listEndpointsQuerySchema = listQuerySchema(["path", "method"]).extend({
 *   ...deletedFilterSchema.shape,
 * });
 */
export function listQuerySchema<const K extends readonly [string, ...string[]]>(sortKeys: K) {
  return z.object({
    page: z.coerce.number().int().min(1, "page は1以上である必要があります").default(1),
    pageSize: z.coerce
      .number()
      .int()
      .refine(
        (size) => (pageSizeOptions as readonly number[]).includes(size),
        `pageSize は ${pageSizeOptions.join(" / ")} のいずれかである必要があります`,
      )
      // refine は JSON Schema に出ないので、受け付ける値を routes の schema に示す
      .meta({ enum: [...pageSizeOptions] })
      .default(DEFAULT_PAGE_SIZE),
    sort: z.enum(sortKeys).default(sortKeys[0]),
    order: z.enum(sortOrderValues).default("asc"),
    q: textFilterSchema,
  });
}

/** 表の列の文字入力による検索。空なら条件なし（matchesAny に1列だけ渡す） */
export const textFilterSchema = z
  .string()
  .trim()
  .max(200, "検索語は200文字以内で入力してください")
  .optional()
  .transform((value) => value || undefined);

/** 表の列の選択式の検索。空なら条件なし */
export const choiceFilterSchema = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), z.enum(values).optional());

/** 担当の条件で未割当を表す値（一覧 API の assigneeUserId と、画面の URL で使う） */
export const UNASSIGNED_ASSIGNEE = "none";
export type AssigneeFilter = number | typeof UNASSIGNED_ASSIGNEE;

/** 一覧の担当者の条件。ユーザーの id か、未割当（UNASSIGNED_ASSIGNEE） */
export const assigneeFilterSchema = z
  .union([z.literal(UNASSIGNED_ASSIGNEE), positiveId("assigneeUserId")], {
    error: `assigneeUserIdは正の整数か ${UNASSIGNED_ASSIGNEE} を指定してください`,
  })
  .optional();
