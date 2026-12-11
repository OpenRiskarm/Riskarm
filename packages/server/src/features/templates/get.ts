import type { TemplateResponse } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { findingTemplates } from "../../db/schema";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import { TEMPLATE_NOT_FOUND, templateIdParamSchema } from "./schema";

const factory = createFactory<AppEnv>();

/** 削除済みのテンプレートは管理者だけが見られる */
export const getTemplateHandler = factory.createHandlers(
  zValidator("param", templateIdParamSchema),
  async (c) => {
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const [template] = await db.select().from(findingTemplates).where(eq(findingTemplates.id, id));

    if (!template || (template.deleted && !authenticatedUser(c).isAdmin)) {
      return c.json({ error: TEMPLATE_NOT_FOUND }, 404);
    }

    return c.json<TemplateResponse>(template, 200);
  },
);
