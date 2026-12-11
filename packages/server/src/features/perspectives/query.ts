import type { PerspectiveResponse } from "@riskarm/shared";
import { eq, getTableColumns, isNull, or, type SQL } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import { domains, perspectives } from "../../db/schema";
import { activeDomainExists } from "../domains/query";
import { activeTemplateId } from "../templates/query";

type Db = AppEnv["Variables"]["db"];

/** このドメインで使える診断観点（グローバルとそのドメイン固有のもの） */
export const usableInDomain = (domainId: number): SQL | undefined =>
  or(isNull(perspectives.domainId), eq(perspectives.domainId, domainId));

/**
 * 一般ユーザーには、削除されたドメインに固有の診断観点を見せない。管理者には条件を付けない
 */
export const visibleTo = (user: SafeUser | undefined): SQL | undefined =>
  user?.isAdmin
    ? undefined
    : or(isNull(perspectives.domainId), activeDomainExists(perspectives.domainId));

/**
 * 応答に使う列。既定のテンプレートが削除済みなら未設定（null）として読む（一覧と同じ）。
 * 取得の select にも、作成・更新・復元の returning にも使う
 */
export const perspectiveColumns = {
  ...getTableColumns(perspectives),
  defaultTemplateId: activeTemplateId(perspectives.defaultTemplateId),
};

/** 行の domainId を、スコープの表示に使うドメインの名前に置き換える */
export async function toPerspectiveResponse(
  db: Db,
  { domainId, ...row }: typeof perspectives.$inferSelect,
): Promise<PerspectiveResponse> {
  if (domainId === null) return { ...row, domain: null };
  const [domain] = await db
    .select({ id: domains.id, name: domains.name, deleted: domains.deleted })
    .from(domains)
    .where(eq(domains.id, domainId));
  if (!domain) {
    throw new Error(`診断観点 ${row.id} のドメイン ${domainId} がありません`);
  }
  return { ...row, domain };
}
