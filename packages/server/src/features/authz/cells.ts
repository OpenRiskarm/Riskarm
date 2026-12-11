import {
  AUTHZ_NOT_SPLIT,
  type AuthzCellResponse,
  AuthzTarget,
  upsertCellSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authzCells, authzSplitEndpoints, domainRoles, domains, endpoints } from "../../db/schema";
import { nextVersion } from "../../shared/optional-version";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

export const upsertCellHandler = factory.createHandlers(
  zValidator("json", upsertCellSchema),
  async (c) => {
    const db = c.get("db");
    const { endpointId, roleId, target, version, ...changes } = c.req.valid("json");

    // ロールをエンドポイントと同じドメインで結合し、同じドメインの有効なものだけを通す
    const [found] = await db
      .select({ split: authzSplitEndpoints.endpointId })
      .from(endpoints)
      .innerJoin(domains, eq(endpoints.domainId, domains.id))
      .innerJoin(domainRoles, eq(domainRoles.domainId, endpoints.domainId))
      .leftJoin(authzSplitEndpoints, eq(authzSplitEndpoints.endpointId, endpoints.id))
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(domainRoles.id, roleId),
          eq(endpoints.deleted, false),
          eq(domainRoles.deleted, false),
          eq(domains.deleted, false),
        ),
      );
    if (!found) {
      return c.json({ error: "同じドメインの有効なエンドポイントとロールが見つかりません" }, 404);
    }
    if (target === AuthzTarget.OTHER && found.split === null) {
      return c.json({ error: AUTHZ_NOT_SPLIT }, 400);
    }

    const now = new Date().toISOString();
    const key = [authzCells.endpointId, authzCells.roleId, authzCells.target];
    // 省略した値（undefined）は SET に含まれず、現在値を保つ
    const set = { ...changes, version: nextVersion(authzCells.version), updatedAt: now };
    const insert = db.insert(authzCells).values({
      endpointId,
      roleId,
      target,
      expected: changes.expected ?? null,
      actual: changes.actual ?? "UNVERIFIED",
      note: changes.note ?? "",
      updatedAt: now,
    });
    // 同期 CLI は version を送る。0 は「行が無い（未設定のセル）」で、他の人が先に保存していれば不一致
    const [cell] =
      version === undefined
        ? await insert.onConflictDoUpdate({ target: key, set }).returning()
        : version === 0
          ? await insert.onConflictDoNothing({ target: key }).returning()
          : await db
              .update(authzCells)
              .set(set)
              .where(
                and(
                  eq(authzCells.endpointId, endpointId),
                  eq(authzCells.roleId, roleId),
                  eq(authzCells.target, target),
                  eq(authzCells.version, version),
                ),
              )
              .returning();
    if (!cell) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json<AuthzCellResponse>(cell, 200);
  },
);
