import { and, eq, getTableColumns, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { AppEnv, SafeUser } from "../../app";
import { domains } from "../../db/schema";

type Db = AppEnv["Variables"]["db"];

export const DOMAIN_NOT_FOUND = "診断対象ドメインが見つかりません";

/**
 * 扱えるドメインの条件。管理者は削除済みのドメインも扱え、それ以外のユーザーは復元してから扱う。
 * user を省略すると、管理者でも削除済みのドメインを除く。domains を join した query に使う
 */
export function domainVisibleTo(user?: SafeUser): SQL | undefined {
  return user?.isAdmin ? undefined : eq(domains.deleted, false);
}

/** 読み書きできるドメインの条件。権限は domainVisibleTo と同じ */
export function domainAccessCondition(id: number, user?: SafeUser) {
  return and(eq(domains.id, id), domainVisibleTo(user));
}

/**
 * column のドメインが削除されていないこと。
 * 主キーで1行ずつ引く相関サブクエリにする（`IN (SELECT id … WHERE deleted = 0)` は全ドメインの行を読む）
 */
export function activeDomainExists(column: SQLWrapper): SQL {
  return sql`EXISTS (SELECT 1 FROM ${domains} WHERE ${domains.id} = ${column} AND ${domains.deleted} = 0)`;
}

/** 配下の一覧を見られるドメイン。削除済みのドメインは管理者だけが見られる */
export async function findReadableDomain(db: Db, domainId: number, user: SafeUser | undefined) {
  const [domain] = await db
    .select({ id: domains.id, name: domains.name, url: domains.url, deleted: domains.deleted })
    .from(domains)
    .where(domainAccessCondition(domainId, user));
  return domain;
}

/** 配下に登録できるドメイン。削除済みのドメインには管理者でも追加しない */
export async function findActiveDomain(db: Db, domainId: number) {
  const [domain] = await db
    .select({ id: domains.id, name: domains.name, url: domains.url })
    .from(domains)
    .where(domainAccessCondition(domainId));
  return domain;
}

/** ドメインの応答の列。報告書の設定は大きくなり得るので、報告書の設定の API だけが返す */
const {
  reportLayout: _layout,
  reportAuthor: _author,
  reportSections: _sections,
  reportConfigVersion: _reportConfigVersion,
  ...domainResponseColumns
} = getTableColumns(domains);

export { domainResponseColumns };
