import { PERSPECTIVE_NOT_FOUND } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { perspectives } from "../../db/schema";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { perspectiveIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const deletePerspectiveHandler = factory.createHandlers(
  zValidator("param", perspectiveIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");

    // findings と同じく冪等。存在しない場合のみ 404
    const [deleted] = await c
      .get("db")
      .update(perspectives)
      .set(softDeleteSet(perspectives, true))
      .where(eq(perspectives.id, id))
      .returning({ id: perspectives.id });

    if (!deleted) {
      return c.json({ error: PERSPECTIVE_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id: deleted.id }, 200);
  },
);
