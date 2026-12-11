import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domainCredentials } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findReadableDomain } from "../domains/query";
import { loadCredentials } from "./query";
import { domainCredentialParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

// shortcut: ページングなし。1ドメインのアカウントは数十件の想定
export const listCredentialsHandler = factory.createHandlers(
  zValidator("param", domainCredentialParamSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");

    if (!(await findReadableDomain(db, domainId, authenticatedUser(c)))) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    return c.json(await loadCredentials(db, eq(domainCredentials.domainId, domainId)), 200);
  },
);
