import type { DomainRevisionSnapshot } from "@riskarm/shared";
import { domains } from "../../db/schema";
import { revisionHandlers } from "../revisions/handlers";
import { DOMAIN_NOT_FOUND, domainAccessCondition } from "./query";

export const {
  listRevisionsHandler: listDomainRevisionsHandler,
  getRevisionHandler: getDomainRevisionHandler,
} = revisionHandlers({
  entity: "domain",
  notFound: DOMAIN_NOT_FOUND,
  find: (db, id, user) =>
    db
      .select({ version: domains.version, createdAt: domains.createdAt })
      .from(domains)
      .where(domainAccessCondition(id, user))
      .get(),
  toSnapshot: (_db, stored): DomainRevisionSnapshot => stored,
});
