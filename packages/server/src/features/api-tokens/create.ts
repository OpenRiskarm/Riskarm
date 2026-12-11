import { ADMIN_REQUIRED, type CreateApiTokenResponse, createApiTokenSchema } from "@riskarm/shared";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { z } from "zod";
import type { AppEnv } from "../../app";
import { apiTokens, users } from "../../db/schema";
import { generateApiToken, hashApiToken } from "../../lib/crypto";
import { authenticatedUser } from "../../middleware/auth";
import { notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ownerId のユーザーのトークンを作る。平文は戻り値にだけ含め、保存するのはハッシュだけ。
 * 所有者の存在と condition を INSERT と同じ文で確かめ、満たさなければ作らずに undefined を返す
 */
export async function createApiToken(
  db: AppEnv["Variables"]["db"],
  ownerId: number,
  { name, expiresInDays, admin, readOnly }: z.output<typeof createApiTokenSchema>,
  condition?: SQL,
): Promise<CreateApiTokenResponse | undefined> {
  const token = generateApiToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInDays * DAY_MS).toISOString();
  const [row] = await db
    .insert(apiTokens)
    .select(
      db
        .select({
          // INTEGER PRIMARY KEY に NULL を入れると採番する
          id: sql<number>`NULL`.as("id"),
          userId: users.id,
          name: sql<string>`${name}`.as("name"),
          tokenHash: sql<string>`${await hashApiToken(token)}`.as("token_hash"),
          admin: sql<boolean>`${admin ? 1 : 0}`.as("admin"),
          readOnly: sql<boolean>`${readOnly ? 1 : 0}`.as("read_only"),
          createdAt: sql<string>`${now.toISOString()}`.as("created_at"),
          expiresAt: sql<string>`${expiresAt}`.as("expires_at"),
        })
        .from(users)
        .where(and(eq(users.id, ownerId), condition)),
    )
    .returning({
      id: apiTokens.id,
      name: apiTokens.name,
      admin: apiTokens.admin,
      readOnly: apiTokens.readOnly,
      createdAt: apiTokens.createdAt,
      expiresAt: apiTokens.expiresAt,
    });
  return row && { ...row, token };
}

export const createApiTokenHandler = factory.createHandlers(
  zValidator("json", createApiTokenSchema),
  async (c) => {
    const user = authenticatedUser(c);
    const input = c.req.valid("json");
    if (input.admin && !user.isAdmin) {
      return c.json(ADMIN_REQUIRED, 403);
    }
    // 認証の後に管理者から外されたときに作らないよう、INSERT と同じ文で確かめる
    const created = await createApiToken(
      c.get("db"),
      user.id,
      input,
      input.admin ? eq(users.isAdmin, true) : undefined,
    );
    if (!created) {
      if (input.admin) {
        return c.json(ADMIN_REQUIRED, 403);
      }
      // 認証の後に本人が削除された
      throw new Error(`トークンの所有者のユーザー ${user.id} が見つかりません`);
    }

    // 不正に発行されたときに気付けるよう、ログインと同じく通知する
    notify(c, {
      kind: "apiToken.created",
      actor: user.username,
      name: input.name,
      ...(input.admin && { admin: true }),
      ...(input.readOnly && { readOnly: true }),
    });

    return c.json<CreateApiTokenResponse>(created, 201);
  },
);
