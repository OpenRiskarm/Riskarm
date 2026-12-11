import { credentialInputSchema } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domainCredentials } from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { insertCredentialUsers, loadCredential, validateCredentialRefs } from "./query";
import { domainCredentialParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const createCredentialHandler = factory.createHandlers(
  zValidator("param", domainCredentialParamSchema),
  zValidator("json", credentialInputSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    const { userIds, ...data } = c.req.valid("json");

    if (!(await findActiveDomain(db, domainId))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    const invalid = await validateCredentialRefs(db, domainId, data.roleId, userIds);
    if (invalid) {
      return c.json({ error: invalid }, 400);
    }

    const insertCredential = db
      .insert(domainCredentials)
      .values({ ...data, domainId })
      .returning({ id: domainCredentials.id });

    let id: number;
    if (userIds.length === 0) {
      [{ id }] = await insertCredential;
    } else {
      // 同じ batch（トランザクション）の中なので、直前に入れた行が id の最大値になる
      [[{ id }]] = await runBatch(db, [
        insertCredential,
        insertCredentialUsers(
          db,
          sql`(SELECT max(${domainCredentials.id}) FROM ${domainCredentials})`,
          userIds,
        ),
      ]);
    }

    const created = await loadCredential(db, id);
    if (!created) {
      throw new Error(`作成したアカウント ${id} を読み直せません`);
    }
    return c.json(created, 201);
  },
);
