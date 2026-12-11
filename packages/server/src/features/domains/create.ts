import { createDomainSchema } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains } from "../../db/schema";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";
import { existingAttributeIdsSql } from "../attributes/existing-ids";
import { domainResponseColumns } from "./query";

const factory = createFactory<AppEnv>();

export const createDomainHandler = factory.createHandlers(
  zValidator("json", createDomainSchema),
  async (c) => {
    const db = c.get("db");
    const body = c.req.valid("json");

    const [domain] = await db
      .insert(domains)
      .values({
        ...body,
        attributeIds: existingAttributeIdsSql(body.attributeIds),
        createdAt: new Date().toISOString(),
        deleted: false,
      })
      .returning(domainResponseColumns);

    notify(c, {
      kind: "domain.created",
      actor: actorName(c),
      domain: { id: domain.id, name: domain.name },
    });

    return c.json(domain, 201);
  },
);
