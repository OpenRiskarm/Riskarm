import type { ApiTokenResponse } from "@riskarm/shared";
import { desc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { apiTokens } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";

const factory = createFactory<AppEnv>();

/** 期限切れのものも返す。画面で期限切れと表示し、削除できるようにする */
export function listApiTokens(
  db: AppEnv["Variables"]["db"],
  ownerId: number,
): Promise<ApiTokenResponse[]> {
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      admin: apiTokens.admin,
      readOnly: apiTokens.readOnly,
      createdAt: apiTokens.createdAt,
      expiresAt: apiTokens.expiresAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, ownerId))
    .orderBy(desc(apiTokens.id));
}

export const listApiTokensHandler = factory.createHandlers(async (c) => {
  const rows = await listApiTokens(c.get("db"), authenticatedUser(c).id);
  return c.json<ApiTokenResponse[]>(rows, 200);
});
