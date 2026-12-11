import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, domainAccessCondition, domainResponseColumns } from "./query";
import { domainIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getDomainHandler = factory.createHandlers(
  zValidator("param", domainIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const user = authenticatedUser(c);
    const { id } = c.req.valid("param");

    const [domain] = await db
      .select(domainResponseColumns)
      .from(domains)
      .where(domainAccessCondition(id, user))
      .limit(1);

    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }

    return c.json(domain, 200);
  },
);
