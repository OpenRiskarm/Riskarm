import { and, eq, type SQL } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { apiTokens } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { API_TOKEN_NOT_FOUND, apiTokenIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/**
 * ownerId のユーザーのトークンだけを削除する。削除したトークンの名前を返し、無ければ undefined。
 * 他人のトークンは存在を明かさないよう、無いときと同じ扱いにする。condition を満たさなければ削除しない
 */
export async function deleteApiToken(
  db: AppEnv["Variables"]["db"],
  ownerId: number,
  tokenId: number,
  condition?: SQL,
): Promise<{ name: string } | undefined> {
  const [deleted] = await db
    .delete(apiTokens)
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, ownerId), condition))
    .returning({ name: apiTokens.name });
  return deleted;
}

export const deleteApiTokenHandler = factory.createHandlers(
  zValidator("param", apiTokenIdParamSchema),
  async (c) => {
    const { id } = c.req.valid("param");
    const deleted = await deleteApiToken(c.get("db"), authenticatedUser(c).id, id);
    if (!deleted) {
      return c.json({ error: API_TOKEN_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id }, 200);
  },
);
