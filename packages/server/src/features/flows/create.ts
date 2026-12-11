import { type FlowResponse, flowInputSchema } from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { flows } from "../../db/schema";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { zValidator } from "../../shared/validator";
import { DOMAIN_NOT_FOUND, findActiveDomain } from "../domains/query";
import { insertFlowSteps, toFlowSteps, validateFlowSteps } from "./query";
import { domainFlowParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

export const createFlowHandler = factory.createHandlers(
  zValidator("param", domainFlowParamSchema),
  zValidator("json", flowInputSchema),
  async (c) => {
    const db = c.get("db");
    const { domainId } = c.req.valid("param");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const { steps, ...data } = stripAttachmentSignaturesInRecord(c.req.valid("json"));

    const domain = await findActiveDomain(db, domainId);
    if (!domain) {
      return c.json({ error: DOMAIN_NOT_FOUND }, 404);
    }
    const refs = await validateFlowSteps(db, domainId, steps);
    if ("error" in refs) {
      return c.json({ error: refs.error }, 400);
    }

    // 同じ batch（トランザクション）の中なので、直前に入れた行が id の最大値になる
    const [[created]] = await runBatch(db, [
      db
        .insert(flows)
        .values({ ...data, domainId })
        .returning(),
      insertFlowSteps(db, sql`(SELECT max(${flows.id}) FROM ${flows})`, steps),
    ]);
    return c.json<FlowResponse>({ ...created, steps: toFlowSteps(steps, refs, domain.url) }, 201);
  },
);
