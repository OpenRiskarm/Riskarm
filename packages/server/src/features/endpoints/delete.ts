import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { endpoints } from "../../db/schema";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { ENDPOINT_NOT_FOUND } from "./query";
import { endpointIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const deleteEndpointHandler = factory.createHandlers(
  zValidator("param", endpointIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");

    // findings と同じく冪等。存在しない場合のみ 404
    const [deleted] = await c
      .get("db")
      .update(endpoints)
      .set(softDeleteSet(endpoints, true))
      .where(eq(endpoints.id, id))
      .returning({ id: endpoints.id });

    if (!deleted) {
      return c.json({ error: ENDPOINT_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id: deleted.id }, 200);
  },
);
