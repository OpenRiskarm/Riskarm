import { z } from "zod";
import {
  AUTHZ_TARGET_LABELS,
  AuthzActual,
  type AuthzExpectation,
  AuthzTarget,
  authzActualValues,
  authzExpectationValues,
  authzTargetValues,
  findingStatusValues,
} from "../enums";
import { endpointSummarySchema } from "./endpoints";
import { versionSchema } from "./fields";
import { deletedFilterSchema } from "./list";

/** 期待を設定していないセルの表示 */
export const AUTHZ_EXPECTATION_UNSET_LABEL = "未設定";

/** 認可マトリクスの食い違いから Finding を作成するときに使う、seed のテンプレートのタイトル */
export const AUTHZ_FINDING_TEMPLATE_TITLE = "{機能名}におけるアクセス制御の不備";

export const roleNameSchema = z
  .string()
  .trim()
  .min(1, "ロール名を入力してください")
  .max(100, "ロール名は100文字以内で入力してください");

/** 期待を設定済みで結果を確認済みなのに、両者が食い違う。セルの行が無ければ食い違わない */
export function isAuthzMismatch(
  cell: { expected: AuthzExpectation | null; actual: AuthzActual } | undefined,
): boolean {
  return (
    cell?.expected != null &&
    cell.actual !== AuthzActual.UNVERIFIED &&
    cell.expected !== cell.actual
  );
}

/** セル（エンドポイント × ロール × 対象） */
export interface AuthzCellKey {
  endpointId: number;
  roleId: number;
  target: AuthzTarget;
}

/** セルを一意に表す文字列 */
export function authzCellKey(cell: AuthzCellKey): string {
  return `${cell.endpointId}:${cell.roleId}:${cell.target}`;
}

export interface AuthzRow<E> {
  endpoint: E;
  target: AuthzTarget;
  /** 他の利用者のデータの行に分けたエンドポイントの行 */
  split: boolean;
}

/**
 * 開くセル。分割していないエンドポイントの他の利用者のデータ（分割を解除する前の URL など）は表に行が無いので、
 * 自分のデータのセルにする
 */
export function displayedCellKey(
  key: AuthzCellKey,
  splitEndpointIds: readonly number[],
): AuthzCellKey {
  return key.target === AuthzTarget.OTHER && !splitEndpointIds.includes(key.endpointId)
    ? { ...key, target: AuthzTarget.OWN }
    : key;
}

/** 行を一意に表す文字列（React の key や表のキー操作の行に使う） */
export function authzRowKey(row: { endpoint: { id: number }; target: AuthzTarget }): string {
  return `${row.endpoint.id}:${row.target}`;
}

/**
 * 表に出す行の並び。分割したエンドポイントだけ、自分のデータの直後に他の利用者のデータの行を置く。
 * 分割を解除したエンドポイントの OTHER のセルはサーバに残るが、ここで行を作らないので表示されない
 */
export function authzRows<E extends { id: number }>(
  endpoints: readonly E[],
  splitEndpointIds: readonly number[],
): AuthzRow<E>[] {
  const split = new Set(splitEndpointIds);
  return endpoints.flatMap((endpoint): AuthzRow<E>[] =>
    split.has(endpoint.id)
      ? [
          { endpoint, target: AuthzTarget.OWN, split: true },
          { endpoint, target: AuthzTarget.OTHER, split: true },
        ]
      : [{ endpoint, target: AuthzTarget.OWN, split: false }],
  );
}

/** 発生箇所や報告書でのロールの表示。他の利用者のデータのときだけ対象を添える。ロールが無ければ空 */
export function authzRoleLabel(role: { name: string; target: AuthzTarget } | null): string {
  if (!role) return "";
  return role.target === AuthzTarget.OTHER
    ? `${role.name}（${AUTHZ_TARGET_LABELS[AuthzTarget.OTHER]}）`
    : role.name;
}

/** 認可マトリクスの行見出し。分割した行は対象を添える */
export function authzRowLabel(label: string, row: { target: AuthzTarget; split: boolean }): string {
  return row.split ? `${label}（${AUTHZ_TARGET_LABELS[row.target]}）` : label;
}

export const domainRoleResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  name: z.string(),
  sortOrder: z.number().int(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type DomainRoleResponse = z.infer<typeof domainRoleResponseSchema>;

export const authzCellResponseSchema = z.object({
  endpointId: z.number().int(),
  roleId: z.number().int(),
  target: z.enum(authzTargetValues),
  /** null は期待値を未設定 */
  expected: z.enum(authzExpectationValues).nullable(),
  actual: z.enum(authzActualValues),
  note: z.string(),
  updatedAt: z.string(),
});

export type AuthzCellResponse = z.infer<typeof authzCellResponseSchema>;

/**
 * ロール × エンドポイントの表。セルの行が無い組み合わせは期待未設定・未確認として扱う。
 * 期待と結果の不一致はクライアントで判定する。
 */
export const authzMatrixResponseSchema = z.object({
  roles: z.array(domainRoleResponseSchema.pick({ id: true, name: true, sortOrder: true })),
  endpoints: z.array(endpointSummarySchema),
  cells: z.array(authzCellResponseSchema.omit({ updatedAt: true })),
  /** 自分のデータと他の利用者のデータの行に分けたエンドポイント */
  splitEndpointIds: z.array(z.number().int()),
});

export type AuthzMatrixResponse = z.infer<typeof authzMatrixResponseSchema>;

/** 発生箇所でセル（エンドポイント × ロール × 対象）に紐づけた、削除されていない Finding */
export const authzLinkedFindingSchema = z.object({
  endpointId: z.number().int(),
  roleId: z.number().int(),
  target: z.enum(authzTargetValues),
  findingId: z.number().int(),
  title: z.string(),
  status: z.enum(findingStatusValues),
});

export type AuthzLinkedFinding = z.infer<typeof authzLinkedFindingSchema>;

/** 認可マトリクスの画面の応答。報告書は Finding を別に読むので、表だけの応答と分ける */
export const authzMatrixPageResponseSchema = authzMatrixResponseSchema.extend({
  findings: z.array(authzLinkedFindingSchema),
});

export type AuthzMatrixPageResponse = z.infer<typeof authzMatrixPageResponseSchema>;

export const listRolesQuerySchema = deletedFilterSchema;

export const roleSchema = z.object({ name: roleNameSchema });
/** version は同期 CLI だけが送る。送られたときだけ一致を確かめる */
export const updateRoleSchema = roleSchema.extend({ version: versionSchema.optional() });

export const reorderRolesSchema = z.object({
  /** 並べたい順のロール ID。位置がそのまま sortOrder になる */
  roleIds: z
    .array(z.number().int().positive())
    .min(1, "ロールを1件以上指定してください")
    .max(100, "ロールは100件以内で指定してください")
    .refine((ids) => new Set(ids).size === ids.length, "同じロールが重複しています"),
});

/** 省略した値は、行があれば現在値を保ち、無ければ既定値（期待未設定・未確認・空のメモ）にする */
export const upsertCellSchema = z
  .object({
    endpointId: z.number().int().positive(),
    roleId: z.number().int().positive(),
    target: z.enum(authzTargetValues).default(AuthzTarget.OWN),
    expected: z.enum(authzExpectationValues).nullable().optional(),
    actual: z.enum(authzActualValues).optional(),
    note: z.string().max(10_000, "メモは10000文字以内で入力してください").optional(),
    /** 同期 CLI だけが送る。0 は行が無いこと（未設定のセル）を表す。送られたときだけ一致を確かめる */
    version: z.number().int().nonnegative().optional(),
  })
  .refine(
    ({ expected, actual, note }) =>
      expected !== undefined || actual !== undefined || note !== undefined,
    "更新する値を指定してください",
  );

export const splitEndpointSchema = z.object({ split: z.boolean() });

export const AUTHZ_SPLIT_LINKED =
  "他の利用者のデータに Finding が紐づいているため、分割を解除できません";
export const AUTHZ_NOT_SPLIT = "このエンドポイントは、他の利用者のデータの行に分けていません";
export const LOCATION_NOT_SPLIT =
  "発生箇所のエンドポイントは、他の利用者のデータの行に分けていません";
