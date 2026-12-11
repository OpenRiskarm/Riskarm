import type { AttributeResponse } from "@riskarm/shared";
import { asc } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { attributes } from "../../db/schema";
import { caseInsensitive } from "../../shared/list-query";

const factory = createFactory<AppEnv>();

/** 件数が少ないのでページングせず全件を返す */
export const listAttributesHandler = factory.createHandlers(async (c) => {
  const rows = await c
    .get("db")
    .select()
    .from(attributes)
    .orderBy(caseInsensitive(attributes.name), asc(attributes.id));
  return c.json<AttributeResponse[]>(rows, 200);
});
