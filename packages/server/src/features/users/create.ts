import { createUserSchema, type UserResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { hashPassword } from "../../lib/crypto";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

export const createUserHandler = factory.createHandlers(
  zValidator("json", createUserSchema),
  async (c) => {
    const db = c.get("db");
    const data = c.req.valid("json");

    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, data.username))
      .get();

    if (existingUser) {
      return c.json({ error: "指定されたユーザー名は既に使われています" }, 409);
    }

    const passwordHash = await hashPassword(data.password);

    try {
      const [newUser] = await db
        .insert(users)
        .values({
          username: data.username,
          passwordHash,
          isAdmin: data.isAdmin,
        })
        .returning({
          id: users.id,
          username: users.username,
          isAdmin: users.isAdmin,
        });

      return c.json<UserResponse>(newUser, 201);
    } catch (err: unknown) {
      if (String(err).includes("UNIQUE constraint failed")) {
        return c.json({ error: "指定されたユーザー名は既に使われています" }, 409);
      }
      throw err;
    }
  },
);
