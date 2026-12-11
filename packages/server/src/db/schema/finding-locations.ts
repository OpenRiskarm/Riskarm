import { authzTargetValues } from "@riskarm/shared";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { domainRoles } from "./authz";
import { endpoints } from "./endpoints";
import { findings } from "./findings";

/** Finding の発生箇所 = エンドポイント＋パラメータ。並びは sortOrder */
export const findingLocations = sqliteTable(
  "finding_locations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    findingId: integer("finding_id")
      .notNull()
      .references(() => findings.id, { onDelete: "cascade" }),
    /**
     * findings.domain_id と同じドメインのエンドポイント。作成・更新時に検証する。
     * 参照中のエンドポイントは物理削除させない。RESTRICT は行ごとにその場で判定するため、
     * ドメインの物理削除で findings 側の CASCADE より先に endpoints が消されると失敗する。
     * NO ACTION（既定）は文の終わりに判定するので、ドメインごとの削除は通る。
     */
    endpointId: integer("endpoint_id")
      .notNull()
      .references(() => endpoints.id),
    parameter: text("parameter").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * 認可マトリクスのセル（endpoint_id × role_id）に対応づけるときのロール。findings.domain_id と同じドメインのもの。
     * ロールは論理削除なので、物理削除はドメインごとの削除だけ（NO ACTION の理由は endpoint_id と同じ）。
     * insertFindingLocations の INSERT…SELECT は列の定義順に値を並べるため、列は末尾に追加する
     */
    roleId: integer("role_id").references(() => domainRoles.id),
    /** セルの対象。OTHER は分割したエンドポイントだけ（作成・更新時に検証する）。ロールが無い行では使わない */
    target: text("target", { enum: authzTargetValues }).notNull().default("OWN"),
  },
  (table) => [
    index("finding_locations_finding_id_sort_order_idx").on(table.findingId, table.sortOrder),
    // 認可マトリクスに紐づく Finding の取得、ドメインの物理削除で domain_roles が消えるときの外部キーの確認、
    // 分割の解除で、エンドポイントの他の利用者のデータに紐づく発生箇所があるかの確認
    index("finding_locations_role_id_endpoint_id_idx").on(table.roleId, table.endpointId),
  ],
);

export type FindingLocationRow = typeof findingLocations.$inferSelect;
