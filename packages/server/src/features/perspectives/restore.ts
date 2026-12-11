import { PERSPECTIVE_NOT_FOUND, type PerspectiveResponse } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { perspectives } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { softDeleteSet } from "../../shared/soft-delete";
import { zValidator } from "../../shared/validator";
import { perspectiveColumns, toPerspectiveResponse, visibleTo } from "./query";
import { perspectiveIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const restorePerspectiveHandler = factory.createHandlers(
  zValidator("param", perspectiveIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");

    const db = c.get("db");
    const [restored] = await db
      .update(perspectives)
      .set(softDeleteSet(perspectives, false))
      .where(and(eq(perspectives.id, id), visibleTo(authenticatedUser(c))))
      .returning(perspectiveColumns);

    if (!restored) {
      return c.json({ error: PERSPECTIVE_NOT_FOUND }, 404);
    }
    return c.json<PerspectiveResponse>(await toPerspectiveResponse(db, restored), 200);
  },
);
