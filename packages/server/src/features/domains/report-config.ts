import {
  type ReportConfigResponse,
  reportSectionsOrDefault,
  updateReportConfigSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { and, eq, sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { type Domain, domains } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { recordRevision } from "../revisions/record";
import { readSettings } from "../settings/helper";
import { DOMAIN_NOT_FOUND, domainAccessCondition } from "./query";
import { domainIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

type Db = AppEnv["Variables"]["db"];

const reportConfigColumns = {
  reportLayout: domains.reportLayout,
  reportAuthor: domains.reportAuthor,
  reportSections: domains.reportSections,
  reportConfigVersion: domains.reportConfigVersion,
};

async function toReportConfigResponse(
  db: Db,
  domain: Pick<Domain, "reportLayout" | "reportAuthor" | "reportSections" | "reportConfigVersion">,
): Promise<ReportConfigResponse> {
  const { reportAuthor } = await readSettings(db);
  return {
    layout: domain.reportLayout,
    author: domain.reportAuthor,
    sections: reportSectionsOrDefault(domain.reportSections),
    defaultAuthor: reportAuthor,
    version: domain.reportConfigVersion,
  };
}

export const getReportConfigHandler = factory.createHandlers(
  zValidator("param", domainIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const domain = await db
      .select(reportConfigColumns)
      .from(domains)
      .where(domainAccessCondition(id, authenticatedUser(c)))
      .get();
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    return c.json(await toReportConfigResponse(db, domain), 200);
  },
);

export const updateReportConfigHandler = factory.createHandlers(
  zValidator("param", domainIdParamSchema),
  zValidator("json", updateReportConfigSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const user = authenticatedUser(c);
    const { version, ...input } = stripAttachmentSignaturesInRecord(c.req.valid("json"));
    const where = and(domainAccessCondition(id, user), eq(domains.reportConfigVersion, version));
    const next = {
      reportLayout: input.layout,
      reportAuthor: input.author,
      reportSections: input.sections,
    };
    const [, [domain]] = await runBatch(db, [
      recordRevision(db, {
        entity: "domain",
        where,
        next,
        userId: user.id,
        now: new Date().toISOString(),
      }),
      db
        .update(domains)
        .set({
          ...next,
          reportConfigVersion: sql`${domains.reportConfigVersion} + 1`,
          version: sql`${domains.version} + 1`,
        })
        .where(where)
        .returning(reportConfigColumns),
    ]);
    if (domain) {
      return c.json(await toReportConfigResponse(db, domain), 200);
    }
    // 更新されなかった理由がバージョンの不一致か、見えないドメインかを読み直して分ける
    const visible = await db
      .select({ id: domains.id })
      .from(domains)
      .where(domainAccessCondition(id, user))
      .get();
    if (visible) {
      return c.json(VERSION_CONFLICT, 409);
    }
    return c.json({ error: DOMAIN_NOT_FOUND }, 404);
  },
);
