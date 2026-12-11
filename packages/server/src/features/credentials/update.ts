import { updateCredentialSchema, VERSION_CONFLICT } from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domainCredentials, domainCredentialUsers } from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { nextVersion, versionMatches } from "../../shared/optional-version";
import { zValidator } from "../../shared/validator";
import { activeDomainExists } from "../domains/query";
import {
  CREDENTIAL_NOT_FOUND,
  findActiveCredential,
  insertCredentialUsers,
  loadCredential,
  validateCredentialRefs,
} from "./query";
import { credentialIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const updateCredentialHandler = factory.createHandlers(
  zValidator("param", credentialIdParamSchema),
  zValidator("json", updateCredentialSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const { userIds, version, ...data } = c.req.valid("json");

    const credential = await findActiveCredential(db, id);
    if (!credential) {
      return c.json({ error: CREDENTIAL_NOT_FOUND }, 404);
    }
    const invalid = await validateCredentialRefs(db, credential.domainId, data.roleId, userIds, id);
    if (invalid) {
      return c.json({ error: invalid }, 400);
    }

    const active = and(
      eq(domainCredentials.id, id),
      activeDomainExists(domainCredentials.domainId),
      versionMatches(domainCredentials.version, version),
    );
    // 確認の後にドメインが削除されたとき、version が一致しないときは、使用者の置き換えも行わない
    const stillActive = sql`EXISTS (SELECT 1 FROM ${domainCredentials} WHERE ${active})`;
    const [, , updated] = await runBatch(db, [
      db
        .delete(domainCredentialUsers)
        .where(and(eq(domainCredentialUsers.credentialId, id), stillActive)),
      insertCredentialUsers(db, id, userIds, stillActive),
      db
        .update(domainCredentials)
        .set({ ...data, version: nextVersion(domainCredentials.version) })
        .where(active)
        .returning({ id: domainCredentials.id }),
    ]);

    if (updated.length === 0) {
      // 上で行があることを確かめたので、version を送っていれば不一致
      return version === undefined
        ? c.json({ error: CREDENTIAL_NOT_FOUND }, 404)
        : c.json(VERSION_CONFLICT, 409);
    }
    return c.json(await loadCredential(db, id), 200);
  },
);
