import { FLOW_NOT_FOUND } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flows } from "../../db/schema";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { activeDomainExists } from "../domains/query";
import { flowIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 論理削除する。エンドポイントと同じく冪等で、存在しない場合だけ 404 */
export const deleteFlowHandler = factory.createHandlers(
  zValidator("param", flowIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const [deleted] = await c
      .get("db")
      .update(flows)
      .set(softDeleteSet(flows, true))
      .where(and(eq(flows.id, id), activeDomainExists(flows.domainId)))
      .returning({ id: flows.id });
    if (!deleted) {
      return c.json({ error: FLOW_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id }, 200);
  },
);
