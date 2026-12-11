import {
  type ApiTokenResponse,
  type CreateApiTokenResponse,
  createUserApiTokenSchema,
  positiveId,
} from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { createApiToken } from "../api-tokens/create";
import { deleteApiToken } from "../api-tokens/delete";
import { listApiTokens } from "../api-tokens/list";
import { API_TOKEN_NOT_FOUND } from "../api-tokens/schema";
import { actorIsStillAdmin, guardedWriteMissResponse } from "./admin-guard";
import { USER_NOT_FOUND, userIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

const userTokenParamSchema = userIdParamSchema.extend({ tokenId: positiveId("トークンID") });

function findTokenOwner(db: AppEnv["Variables"]["db"], id: number) {
  return db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.id, id))
    .get();
}

/** 他のユーザーのトークンへの操作だけを、通知に所有者として含める */
function ownerForNotice(actorId: number, owner: { id: number; username: string }) {
  return actorId === owner.id ? {} : { owner: owner.username };
}

export const listUserApiTokensHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const owner = await findTokenOwner(db, c.req.valid("param").id);
    if (!owner) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }
    return c.json<ApiTokenResponse[]>(await listApiTokens(db, owner.id), 200);
  },
);

export const createUserApiTokenHandler = factory.createHandlers(
  zValidator("param", userIdParamSchema),
  zValidator("json", createUserApiTokenSchema),
  async (c) => {
    const db = c.get("db");
    const actor = authenticatedUser(c);
    const owner = await findTokenOwner(db, c.req.valid("param").id);
    if (!owner) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }

    const input = c.req.valid("json");
    const created = await createApiToken(db, owner.id, input, actorIsStillAdmin(db, actor.id));
    if (!created) {
      return guardedWriteMissResponse(c, actor.id, owner.id);
    }
    notify(c, {
      kind: "apiToken.created",
      actor: actor.username,
      name: input.name,
      ...ownerForNotice(actor.id, owner),
      ...(input.readOnly && { readOnly: true }),
    });

    return c.json<CreateApiTokenResponse>(created, 201);
  },
);

export const deleteUserApiTokenHandler = factory.createHandlers(
  zValidator("param", userTokenParamSchema),
  async (c) => {
    const db = c.get("db");
    const actor = authenticatedUser(c);
    const { id, tokenId } = c.req.valid("param");
    const owner = await findTokenOwner(db, id);
    if (!owner) {
      return c.json({ error: USER_NOT_FOUND }, 404);
    }

    const deleted = await deleteApiToken(db, owner.id, tokenId, actorIsStillAdmin(db, actor.id));
    if (!deleted) {
      return guardedWriteMissResponse(c, actor.id, owner.id, {
        onTargetExists: () => c.json({ error: API_TOKEN_NOT_FOUND }, 404),
      });
    }
    // 自分のトークンの削除は本人用の画面と同じく通知しない
    if (actor.id !== owner.id) {
      notify(c, {
        kind: "apiToken.revoked",
        actor: actor.username,
        owner: owner.username,
        name: deleted.name,
      });
    }

    return c.json({ success: true, id: tokenId }, 200);
  },
);
