import {
  type AuthzMatrixResponse,
  type DomainRoleResponse,
  listRolesQuerySchema,
  reorderRolesSchema,
  roleSchema,
  updateRoleSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domainRoles } from "../../db/schema";
import { authenticatedUser, deletedListAdminOnly } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { isConstraintError } from "../../shared/db-errors";
import { inJsonArray } from "../../shared/json-each";
import { isVersionConflict, nextVersion, versionMatches } from "../../shared/optional-version";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import {
  activeDomainExists,
  DOMAIN_NOT_FOUND,
  findActiveDomain,
  findReadableDomain,
} from "../domains/query";
import { splitEndpointsOfOtherLocations } from "./query";
import {
  DUPLICATE_ROLE,
  domainAuthzParamSchema,
  ROLE_NOT_FOUND,
  roleIdParamSchema,
} from "./schema";

const factory = createFactory<AppEnv>();

/** ロールの一覧。deleted=only（管理者のみ）は復元の候補を返す */
export const listRolesHandler = factory.createHandlers(
  zValidator("param", domainAuthzParamSchema),
  zValidator("query", listRolesQuerySchema),
  deletedListAdminOnly("ロール"),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { domainId } = c.req.valid("param");
    const { deleted } = c.req.valid("query");

    if (!(await findReadableDomain(db, domainId, user))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const roles = await db
      .select()
      .from(domainRoles)
      .where(and(eq(domainRoles.domainId, domainId), eq(domainRoles.deleted, deleted === "only")))
      .orderBy(asc(domainRoles.sortOrder), asc(domainRoles.id));
    return c.json<DomainRoleResponse[]>(roles, 200);
  },
);

export const createRoleHandler = factory.createHandlers(
  zValidator("param", domainAuthzParamSchema),
  zValidator("json", roleSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { name } = c.req.valid("json");

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // 末尾に並べる。同じ名前の有効なロールは部分 unique インデックスで弾かれ、行が返らない
    const [created] = await db
      .insert(domainRoles)
      .values({
        domainId,
        name,
        sortOrder: sql`(SELECT coalesce(max(${domainRoles.sortOrder}), -1) + 1 FROM ${domainRoles} WHERE ${domainRoles.domainId} = ${domainId})`,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      return c.json({ error: DUPLICATE_ROLE }, 409);
    }
    return c.json<DomainRoleResponse>(created, 201);
  },
);

export const renameRoleHandler = factory.createHandlers(
  zValidator("param", roleIdParamSchema),
  zValidator("json", updateRoleSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const { name, version } = c.req.valid("json");
    const active = and(
      eq(domainRoles.id, id),
      eq(domainRoles.deleted, false),
      activeDomainExists(domainRoles.domainId),
    );

    // 削除済みのロールは復元してから名前を変える。削除済みドメインのロールは変えない
    let renamed: DomainRoleResponse | undefined;
    try {
      [renamed] = await db
        .update(domainRoles)
        .set({
          name,
          version: nextVersion(domainRoles.version),
          updatedAt: new Date().toISOString(),
        })
        .where(and(active, versionMatches(domainRoles.version, version)))
        .returning();
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: DUPLICATE_ROLE }, 409);
      }
      throw err;
    }

    if (!renamed) {
      if (await isVersionConflict(db, domainRoles, active, version)) {
        return c.json(VERSION_CONFLICT, 409);
      }
      return c.json({ error: ROLE_NOT_FOUND }, 404);
    }
    return c.json<DomainRoleResponse>(renamed, 200);
  },
);

/** ドメインの有効なロールすべてを、指定した順に sortOrder 0 から振り直す */
export const reorderRolesHandler = factory.createHandlers(
  zValidator("param", domainAuthzParamSchema),
  zValidator("json", reorderRolesSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { roleIds } = c.req.valid("json");

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // 一部だけを振り直すと、指定しなかったロールの sortOrder と重なって順序が崩れる
    const activeRoles = await db
      .select({ id: domainRoles.id })
      .from(domainRoles)
      .where(and(eq(domainRoles.domainId, domainId), eq(domainRoles.deleted, false)));
    const activeIds = new Set(activeRoles.map((role) => role.id));
    if (roleIds.length !== activeIds.size || roleIds.some((id) => !activeIds.has(id))) {
      return c.json({ error: "このドメインの有効なロールをすべて並べて指定してください" }, 400);
    }

    // json_each の key は配列の添字。件数に関わらず1文で更新する
    const order = JSON.stringify(roleIds);
    const updated = await db
      .update(domainRoles)
      .set({
        sortOrder: sql`(SELECT key FROM json_each(${order}) WHERE value = ${domainRoles.id})`,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(domainRoles.domainId, domainId),
          eq(domainRoles.deleted, false),
          inJsonArray(domainRoles.id, roleIds),
        ),
      )
      .returning({ id: domainRoles.id, name: domainRoles.name, sortOrder: domainRoles.sortOrder });

    updated.sort((a, b) => a.sortOrder - b.sortOrder);
    return c.json<AuthzMatrixResponse["roles"]>(updated, 200);
  },
);

const setDeleted = (deleted: boolean) =>
  factory.createHandlers(zValidator("param", roleIdParamSchema), async (c) => {
    const { id } = c.req.valid("param");

    // 削除後に同じ名前で作り直したロールがあると、復元は部分 unique インデックスに反する
    // 復元では、他の利用者のデータの紐づけがあれば同じトランザクションでエンドポイントを分割し直す
    const db = c.get("db");
    const update = db
      .update(domainRoles)
      .set(softDeleteSet(domainRoles, deleted))
      .where(eq(domainRoles.id, id))
      .returning();
    let row: DomainRoleResponse | undefined;
    try {
      [[row]] = deleted
        ? [await update]
        : await runBatch(db, [
            update,
            splitEndpointsOfOtherLocations(db, sql`finding_locations.role_id = ${id}`),
          ]);
    } catch (err) {
      if (isConstraintError(err, "unique")) {
        return c.json({ error: DUPLICATE_ROLE }, 409);
      }
      throw err;
    }

    if (!row) {
      return c.json({ error: ROLE_NOT_FOUND }, 404);
    }
    return c.json<DomainRoleResponse>(row, 200);
  });

export const deleteRoleHandler = setDeleted(true);
export const restoreRoleHandler = setDeleted(false);
