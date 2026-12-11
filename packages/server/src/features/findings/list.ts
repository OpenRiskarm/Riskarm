import { type FindingListResponse, listFindingsQuerySchema } from "@riskarm/shared";
import { and, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findings } from "../../db/schema";
import { deletedListAdminOnly } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { domainVisibleTo } from "../domains/query";
import { listFindingItems } from "./query";

const factory = createFactory<AppEnv>();

export const listFindingsHandler = factory.createHandlers(
  zValidator("query", listFindingsQuerySchema),
  deletedListAdminOnly("Finding"),
  async (c) => {
    const query = c.req.valid("query");

    // 削除済みの一覧は Finding 自体が削除されたものだけ。ドメインの削除で隠れているだけの Finding は含めない
    const where =
      query.deleted === "only"
        ? eq(findings.deleted, true)
        : and(eq(findings.deleted, false), domainVisibleTo());

    return c.json<FindingListResponse>(await listFindingItems(c.get("db"), query, where), 200);
  },
);
