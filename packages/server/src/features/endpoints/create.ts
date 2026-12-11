import {
  type EndpointCreateResponse,
  endpointInputSchema,
  endpointOptionLabel,
  toStoredOrigin,
} from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { endpoints } from "../../db/schema";
import { isConstraintError } from "../../shared/db-errors";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { ASSIGNEE_NOT_FOUND } from "../test-items/schema";
import { DUPLICATE_ENDPOINT } from "./query";
import { domainEndpointParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const createEndpointHandler = factory.createHandlers(
  zValidator("param", domainEndpointParamSchema),
  zValidator("json", endpointInputSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const data = c.req.valid("json");

    const domain = await findActiveDomain(db, domainId);
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    // 重複キーは部分 unique インデックスで弾かれ、行が返らない
    let created: typeof endpoints.$inferSelect | undefined;
    try {
      [created] = await db
        .insert(endpoints)
        .values({
          ...data,
          origin: toStoredOrigin(data.origin, domain.url),
          domainId,
          source: "manual",
        })
        .onConflictDoNothing()
        .returning();
    } catch (err) {
      if (isConstraintError(err, "foreignKey")) {
        return c.json({ error: ASSIGNEE_NOT_FOUND }, 400);
      }
      throw err;
    }

    if (!created) {
      return c.json({ error: DUPLICATE_ENDPOINT }, 409);
    }
    // 選択肢へその場で加えられるよう、選択肢と同じ表示名を付ける
    return c.json<EndpointCreateResponse>(
      { ...created, label: endpointOptionLabel(created, domain.url) },
      201,
    );
  },
);
