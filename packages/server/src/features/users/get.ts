import type { UserResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { zValidator } from "../../shared/validator";
import { USER_NOT_FOUND, userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getUserHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const user = await db
      .select({
        id: users.id,
        username: users.username,
        isAdmin: users.isAdmin,
      })
      .from(users)
      .where(eq(users.id, id))
      .get();

    if (!user) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }

    return c.json<UserResponse>(user, 200);
  },
);
