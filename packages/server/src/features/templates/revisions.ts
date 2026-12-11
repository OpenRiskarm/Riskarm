import type { TemplateRevisionSnapshot } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { findingTemplates } from "../../db/schema";
import { revisionHandlers } from "../revisions/handlers";
import { TEMPLATE_NOT_FOUND } from "./schema";

export const {
  listRevisionsHandler: listTemplateRevisionsHandler,
  getRevisionHandler: getTemplateRevisionHandler,
} = revisionHandlers({
  entity: "template",
  notFound: TEMPLATE_NOT_FOUND,
  // 取得の API と同じく、削除済みは管理者だけが見られる
  find: async (db, id, user) => {
    const template = await db
      .select({ version: findingTemplates.version, deleted: findingTemplates.deleted })
      .from(findingTemplates)
      .where(eq(findingTemplates.id, id))
      .get();
    if (!template || (template.deleted && !user.isAdmin)) return undefined;
    // テンプレートは作成日時を記録していない
    return { version: template.version, createdAt: null };
  },
  toSnapshot: (_db, stored): TemplateRevisionSnapshot => stored,
});
