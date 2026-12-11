import { PERSPECTIVE_NOT_FOUND, type PerspectiveResponse } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { perspectives } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { perspectiveColumns, toPerspectiveResponse, visibleTo } from "./query";
import { perspectiveIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getPerspectiveHandler = factory.createHandlers(
  zValidator("param", perspectiveIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const db = c.get("db");
    const [perspective] = await db
      .select(perspectiveColumns)
      .from(perspectives)
      .where(and(eq(perspectives.id, id), visibleTo(authenticatedUser(c))));

    if (!perspective || (perspective.deleted && !authenticatedUser(c).isAdmin)) {
      return c.json({ error: PERSPECTIVE_NOT_FOUND }, 404);
    }
    return c.json<PerspectiveResponse>(await toPerspectiveResponse(db, perspective), 200);
  },
);
