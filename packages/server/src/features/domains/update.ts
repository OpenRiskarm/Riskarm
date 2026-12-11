import { normalizeOrigin, updateDomainSchema, VERSION_CONFLICT } from "@riskarm/shared";
import { and, eq, exists, notExists, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains, endpoints } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";
import { recordRevision } from "../revisions/record";
import { DOMAIN_NOT_FOUND, domainAccessCondition, domainResponseColumns } from "./query";
import { domainIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

const relative = alias(endpoints, "relative");

/**
 * ドメインの URL を変えるとき、新しいオリジンを明示したエンドポイントを空のオリジンにそろえる（作成・インポートの toStoredOrigin と同じ規則）。
 * 同じメソッド・パスの空のオリジンの行があるものは部分 unique に反するので残す。削除済みの行は対象にしない。
 * ドメインの更新と同じ batch で、更新の前に実行する。domainUpdatable に更新文と同じ条件を渡し、
 * ドメインが更新されないとき（見えない、バージョンが一致しない）は何もしない。
 *
 * @returns URL がオリジンとして読めなければ null（そろえる対象が無い）
 */
function alignEndpointOrigins(db: Db, domainId: number, url: string, domainUpdatable: SQL) {
  const origin = normalizeOrigin(url);
  if (origin === null) return null;
  return db
    .update(endpoints)
    .set({
      origin: "",
      version: sql`${endpoints.version} + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(endpoints.domainId, domainId),
        eq(endpoints.deleted, false),
        eq(endpoints.origin, origin),
        exists(db.select({ one: sql`1` }).from(domains).where(domainUpdatable)),
        notExists(
          db
            .select({ one: sql`1` })
            .from(relative)
            .where(
              and(
                eq(relative.domainId, endpoints.domainId),
                eq(relative.deleted, false),
                eq(relative.origin, ""),
                eq(relative.method, endpoints.method),
                eq(relative.path, endpoints.path),
              ),
            ),
        ),
      ),
    );
}

export const updateDomainHandler = factory.createHandlers(
  zValidator("param", domainIdParamSchema),
  zValidator("json", updateDomainSchema),
  async (c) => {
    const db = c.get("db");
    const currentUser = authenticatedUser(c);
    const { id } = c.req.valid("param");
    const { version, ...input } = c.req.valid("json");
    const body = {
      ...input,
      attributeIds: existingAttributeIdsSql(input.attributeIds),
    };

    const updateValues = Object.fromEntries(
      Object.entries(body).filter(([_, v]) => v !== undefined),
    );

    const visible = domainAccessCondition(id, currentUser);
    const condition = (
      version === undefined ? visible : and(visible, eq(domains.version, version))
    ) as SQL;

    // 片方だけの更新はスキーマでは判定できない（もう片方は既存値）。
    // APIは信頼境界なので、この場合だけ既存の期間を読み出して突き合わせる。
    if ((body.startDate === undefined) !== (body.endDate === undefined)) {
      const current = await db
        .select({
          startDate: domains.startDate,
          endDate: domains.endDate,
          version: domains.version,
        })
        .from(domains)
        .where(visible)
        .get();
      if (!current) {
        return c.json({ error: DOMAIN_NOT_FOUND }, 404);
      }
      // 取得した後に期間が変わっていると、送った側の知らない値と比べることになる
      if (version !== undefined && current.version !== version) {
        return c.json(VERSION_CONFLICT, 409);
      }

      const startDate = body.startDate ?? current.startDate;
      const endDate = body.endDate ?? current.endDate;
      if (startDate > endDate) {
        return c.json({ error: "開始日は終了日以前である必要があります" }, 400);
      }
    }

    const updateDomain = db
      .update(domains)
      .set({ ...updateValues, version: sql`${domains.version} + 1` })
      .where(condition)
      .returning(domainResponseColumns);
    const align = body.url !== undefined && alignEndpointOrigins(db, id, body.url, condition);
    const record = recordRevision(db, {
      entity: "domain",
      where: condition,
      next: updateValues,
      userId: currentUser.id,
      now: new Date().toISOString(),
    });
    const [updatedDomain] = align
      ? (await runBatch(db, [record, align, updateDomain]))[2]
      : (await runBatch(db, [record, updateDomain]))[1];

    if (!updatedDomain) {
      // 更新されなかった理由がバージョンの不一致か、見えないドメインかを読み直して分ける
      const current =
        version !== undefined &&
        (await db.select({ id: domains.id }).from(domains).where(visible).get());
      if (current) {
        return c.json(VERSION_CONFLICT, 409);
      }
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    notify(c, {
      kind: "domain.updated",
      actor: actorName(c),
      domain: { id: updatedDomain.id, name: updatedDomain.name },
    });

    return c.json(updatedDomain, 200);
  },
);
