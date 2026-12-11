import { z } from "zod";
import { positiveId } from "./list";
import { type RevisionEntity, revisionEntityValues } from "./revisions";

// 同期 CLI（packages/cli の riskarm）が全データを読むための API。削除済みの行は返さない

/** バージョンを持つ種類。URL の名前とバージョンの対象を対応させる */
export const SYNC_SNAPSHOT_KINDS = {
  findings: "finding",
  templates: "template",
  domains: "domain",
} as const satisfies Record<string, RevisionEntity>;
export type SyncSnapshotKind = keyof typeof SYNC_SNAPSHOT_KINDS;

export const SYNC_REVISIONS_MAX_LIMIT = 200;
export const SYNC_SNAPSHOTS_MAX_LIMIT = 100;

const limitSchema = (max: number) =>
  z.coerce
    .number()
    .int()
    .min(1, "limit は 1 以上で指定してください")
    .max(max, `limit は ${max} 以下で指定してください`)
    .default(max);

/** after より後の行を主キーの順に読む */
const afterSchema = z.coerce.number().int().min(0, "after は 0 以上で指定してください").default(0);

export const syncRevisionsQuerySchema = z.object({
  after: afterSchema,
  limit: limitSchema(SYNC_REVISIONS_MAX_LIMIT),
});

export const syncSnapshotsQuerySchema = z.object({
  after: afterSchema,
  limit: limitSchema(SYNC_SNAPSHOTS_MAX_LIMIT),
  /** カンマ区切りの ID。指定した ID のうち、見えるものだけを返す */
  ids: z
    .string()
    .transform((value) => value.split(",").map(Number))
    .pipe(
      z
        .array(z.number("ids は ID をカンマで区切って指定してください").int().positive())
        .max(SYNC_SNAPSHOTS_MAX_LIMIT, `ids は ${SYNC_SNAPSHOTS_MAX_LIMIT} 件まで指定できます`),
    )
    .optional(),
  /** Finding だけに使う */
  domainId: positiveId("domainId").optional(),
});

export const syncRevisionSchema = z.object({
  /** 記録の通し番号。次の取得の after に渡す */
  id: z.number().int(),
  entityType: z.enum(revisionEntityValues),
  entityId: z.number().int(),
  /** 変更後のバージョン */
  version: z.number().int(),
  changedFields: z.array(z.string()),
  /** 変わった項目の変更前の値。削除済みの対象は null */
  before: z.record(z.string(), z.unknown()).nullable(),
  /** 変更したユーザー。削除されたユーザーは null */
  user: z.object({ id: z.number().int(), username: z.string() }).nullable(),
  createdAt: z.string(),
});
export type SyncRevision = z.infer<typeof syncRevisionSchema>;

export const syncRevisionsResponseSchema = z.object({
  items: z.array(syncRevisionSchema),
  /** 続きがあるときの after。無ければ null */
  next: z.number().int().nullable(),
});
export type SyncRevisionsResponse = z.infer<typeof syncRevisionsResponseSchema>;

export const syncSnapshotSchema = z.object({
  id: z.number().int(),
  version: z.number().int(),
  /** Finding だけが持つ */
  domainId: z.number().int().optional(),
  /** テンプレートは作成日時を記録していない */
  createdAt: z.string().optional(),
  /** ドメインだけが持つ。報告書の設定の更新に渡す */
  reportConfigVersion: z.number().int().optional(),
  /** バージョンに残す全項目（更新履歴のバージョンと同じ形） */
  data: z.record(z.string(), z.unknown()),
});
export type SyncSnapshot = z.infer<typeof syncSnapshotSchema>;

export const syncSnapshotsResponseSchema = z.object({
  items: z.array(syncSnapshotSchema),
  next: z.number().int().nullable(),
});
export type SyncSnapshotsResponse = z.infer<typeof syncSnapshotsResponseSchema>;

/** バージョンの記録を持たない種類。URL の名前（GET /api/sync/<名前>） */
export const SYNC_ROW_KINDS = [
  "endpoints",
  "flows",
  "test-items",
  "roles",
  "authz-cells",
  "credentials",
  "scan-runs",
  "perspectives",
  "attributes",
] as const;
export type SyncRowKind = (typeof SYNC_ROW_KINDS)[number];

/**
 * 変更の回数を持つ種類（GET /api/sync/stamps）。templates はテンプレートの削除、users はユーザーの一覧の変更を数える
 */
export const SYNC_STAMP_KINDS = [...SYNC_ROW_KINDS, "templates", "users"] as const;
export type SyncStampKind = (typeof SYNC_STAMP_KINDS)[number];

/** 種類ごとの変更の回数。前に読んだ値と違う種類だけを読み直す */
export type SyncStampsResponse = {
  stamps: Record<string, number>;
  /** ドメインの ID ごとの、診断項目の変更の回数。値が変わったドメインの診断項目だけを読み直す。古いサーバーは返さない */
  testItemsByDomain?: Record<string, number>;
};

export const SYNC_ROWS_MAX_LIMIT = 500;

export const syncRowsQuerySchema = z
  .object({
    after: afterSchema,
    limit: limitSchema(SYNC_ROWS_MAX_LIMIT),
    /** 診断項目だけに指定できる。そのドメインの診断項目を、診断観点と ID の順に読む */
    domainId: positiveId("domainId").optional(),
    /** domainId を指定したときの続きを読む位置。after と組で、前のページの nextPerspectiveId を渡す */
    afterPerspectiveId: z.coerce
      .number()
      .int()
      .min(0, "afterPerspectiveId は 0 以上で指定してください")
      .optional(),
  })
  // after だけでは診断観点の位置が 0 になり、同じ最初のページを返し続ける
  .refine(
    (query) =>
      query.domainId === undefined || query.after === 0 || query.afterPerspectiveId !== undefined,
    {
      message: "domainId と after を指定するときは、afterPerspectiveId も指定してください",
      path: ["afterPerspectiveId"],
    },
  );

export const syncRowSchema = z.object({
  /** 続きを読む位置。認可のセルは ID を持たないので、行の位置（rowid）を返す */
  id: z.number().int(),
  /** ドメインに属する種類だけが持つ */
  domainId: z.number().int().optional(),
  /** 楽観ロックのバージョンを持つ種類だけが持つ */
  version: z.number().int().optional(),
  /** 保存値。他の行への参照は ID で持つ（表示名を含めない） */
  data: z.record(z.string(), z.unknown()),
});
export type SyncRow = z.infer<typeof syncRowSchema>;

export const syncRowsResponseSchema = z.object({
  items: z.array(syncRowSchema),
  next: z.number().int().nullable(),
  /** domainId を指定した診断項目の続きを読む位置。next と組で afterPerspectiveId に渡す */
  nextPerspectiveId: z.number().int().optional(),
});
export type SyncRowsResponse = z.infer<typeof syncRowsResponseSchema>;
