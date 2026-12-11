import { type BulkDeleteResponse, bulkIdsSchema } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domainCredentials } from "../../db/schema";
import { sortedIds } from "../../shared/bulk-soft-delete";
import { inJsonArray } from "../../shared/json-each";
import { zValidator } from "../../shared/validator";
import { activeDomainExists } from "../domains/query";
import { CREDENTIAL_NOT_FOUND } from "./query";
import { credentialIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 物理削除する。使用者の割り当ては CASCADE で消える */
export const deleteCredentialHandler = factory.createHandlers(
  zValidator("param", credentialIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const deleted = await db
      .delete(domainCredentials)
      .where(and(eq(domainCredentials.id, id), activeDomainExists(domainCredentials.domainId)))
      .returning({ id: domainCredentials.id });
    if (deleted.length === 0) {
      return c.json({ error: CREDENTIAL_NOT_FOUND }, 404);
    }
    return c.json({ success: true, id }, 200);
  },
);

/** 一括の物理削除。条件は単体の削除と同じで、削除済みのドメインのアカウントは除く。削除した id を昇順で返す */
export const bulkDeleteCredentialsHandler = factory.createHandlers(
  zValidator("json", bulkIdsSchema),
  async (c) => {
    const { ids } = c.req.valid("json");
    const deleted = await c
      .get("db")
      .delete(domainCredentials)
      .where(
        and(inJsonArray(domainCredentials.id, ids), activeDomainExists(domainCredentials.domainId)),
      )
      .returning({ id: domainCredentials.id });
    return c.json<BulkDeleteResponse>({ deletedIds: sortedIds(deleted) }, 200);
  },
);
