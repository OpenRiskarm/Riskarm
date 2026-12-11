import {
  type EndpointImportResponse,
  importEndpointsSchema,
  toStoredOrigin,
} from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { d1ValueTooLargeError, importBodyLimit } from "../../shared/import-limit";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { domainEndpointParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * 正規化済みのエンドポイントをまとめて登録する。
 * 既存の有効な行やインポートするデータ内の先の行と同じキーのものは登録せず、skipped に数える。
 */
export const importEndpointsHandler = factory.createHandlers(
  importBodyLimit(),
  zValidator("param", domainEndpointParamSchema),
  zValidator("json", importEndpointsSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { endpoints: rows } = c.req.valid("json");

    const domain = await findActiveDomain(db, domainId);
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    const payload = JSON.stringify(
      rows.map((row) => ({ ...row, origin: toStoredOrigin(row.origin, domain.url) })),
    );
    const tooLarge = d1ValueTooLargeError(payload);
    if (tooLarge) {
      return c.json({ error: tooLarge }, 400);
    }

    // 配列を JSON 1つでバインドし、件数に関わらず1文で登録する（D1 のバインド上限は100）。
    // json_each は配列の順に行を返すため、インポートするデータ内の重複は先の行が残る。
    // `WHERE true` は INSERT…SELECT と ON CONFLICT の構文の曖昧さを解くために必要。
    const now = new Date().toISOString();
    const created = await db.all<{ id: number }>(sql`
      INSERT INTO endpoints
        (domain_id, origin, method, path, description, parameters, source, version, deleted, created_at, updated_at)
      SELECT
        ${domainId},
        json_extract(value, '$.origin'),
        json_extract(value, '$.method'),
        json_extract(value, '$.path'),
        json_extract(value, '$.description'),
        json_extract(value, '$.parameters'),
        json_extract(value, '$.source'),
        1, 0, ${now}, ${now}
      FROM json_each(${payload})
      WHERE true
      ON CONFLICT DO NOTHING
      RETURNING id
    `);

    const result = { created: created.length, skipped: rows.length - created.length };
    // すべて重複で何も登録しなかったインポートは通知しない
    if (result.created > 0) {
      notify(c, {
        kind: "endpoint.bulkImported",
        actor: actorName(c),
        domain: { id: domain.id, name: domain.name },
        ...result,
      });
    }

    return c.json<EndpointImportResponse>(result, 201);
  },
);
