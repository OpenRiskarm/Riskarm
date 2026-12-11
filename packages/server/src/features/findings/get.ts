import type { FindingResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { FINDING_NOT_FOUND, loadFindingDetail, loadFindingLinks, toFindingResponse } from "./query";
import { findingIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const getFindingHandler = factory.createHandlers(
  zValidator("param", findingIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    // 閲覧権限の判定は Finding の行で行うが、発生箇所と紐づけは同じ id で引けるので並列に読む
    const [detail, links] = await Promise.all([
      loadFindingDetail(db, id, authenticatedUser(c)),
      loadFindingLinks(db, id),
    ]);
    if (!detail) {
      return c.json({ error: FINDING_NOT_FOUND }, 404);
    }

    return c.json<FindingResponse>(toFindingResponse(detail, links), 200);
  },
);
