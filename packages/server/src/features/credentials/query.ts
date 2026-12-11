import type { CredentialResponse } from "@riskarm/shared";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import type { AppEnv } from "../../app";
import { domainCredentials, domainCredentialUsers, domainRoles, users } from "../../db/schema";
import { inJsonArray } from "../../shared/json-each";
import { findUsableRoles } from "../authz/query";
import { activeDomainExists } from "../domains/query";

type Db = AppEnv["Variables"]["db"];

export const CREDENTIAL_NOT_FOUND = "アカウントが見つかりません";
export const CREDENTIAL_ROLE_NOT_FOUND = "ロールが見つかりません";
export const CREDENTIAL_USER_NOT_FOUND = "使用者に指定したユーザーが見つかりません";

/**
 * 条件に合うアカウントを、ロールの並び順（ロールなし・削除済みのロールは最後）で返す。
 * 使用者はアカウントごとに JSON へまとめ、1回のクエリで読む。
 * `where` には domain_credentials の列を使える。
 */
export async function loadCredentials(
  db: Db,
  where: SQL | undefined,
): Promise<CredentialResponse[]> {
  const rows = await db
    .select({
      credential: domainCredentials,
      role: { id: domainRoles.id, name: domainRoles.name, deleted: domainRoles.deleted },
      users: sql<string>`(
        SELECT json_group_array(json_object('id', id, 'username', username))
        FROM (
          SELECT ${users.id} AS id, ${users.username} AS username
          FROM ${domainCredentialUsers}
          INNER JOIN ${users} ON ${users.id} = ${domainCredentialUsers.userId}
          WHERE ${domainCredentialUsers.credentialId} = ${domainCredentials.id}
          ORDER BY ${users.username} COLLATE NOCASE, ${users.id}
        )
      )`,
    })
    .from(domainCredentials)
    .leftJoin(domainRoles, eq(domainRoles.id, domainCredentials.roleId))
    .where(where)
    .orderBy(
      sql`CASE WHEN ${domainRoles.deleted} = 0 THEN ${domainRoles.sortOrder} END NULLS LAST`,
      asc(domainCredentials.id),
    );
  return rows.map(({ credential, role, users: usersJson }) => {
    const { createdAt: _, roleId: __, ...rest } = credential;
    return { ...rest, role, users: JSON.parse(usersJson) };
  });
}

export async function loadCredential(db: Db, id: number): Promise<CredentialResponse | undefined> {
  const [credential] = await loadCredentials(db, eq(domainCredentials.id, id));
  return credential;
}

/** 更新・削除できるアカウント。削除済みのドメインのものは誰も変更できない */
export async function findActiveCredential(db: Db, id: number) {
  return db
    .select({ id: domainCredentials.id, domainId: domainCredentials.domainId })
    .from(domainCredentials)
    .where(and(eq(domainCredentials.id, id), activeDomainExists(domainCredentials.domainId)))
    .get();
}

/**
 * ロールと使用者を指定できるか確かめる。
 *
 * @param credentialId 更新時に渡す。このアカウントに紐づけ済みのロールは削除済みでも指定できる
 * @returns 指定できなければ、その理由
 */
export async function validateCredentialRefs(
  db: Db,
  domainId: number,
  roleId: number | null,
  userIds: readonly number[],
  credentialId?: number,
): Promise<string | undefined> {
  const [roles, foundUsers] = await Promise.all([
    findUsableRoles(
      db,
      domainId,
      roleId === null ? [] : [roleId],
      credentialId === undefined
        ? undefined
        : sql`EXISTS (SELECT 1 FROM domain_credentials WHERE domain_credentials.id = ${credentialId} AND domain_credentials.role_id = domain_roles.id)`,
    ),
    userIds.length === 0
      ? []
      : db.select({ id: users.id }).from(users).where(inJsonArray(users.id, userIds)),
  ]);
  if (!roles) return CREDENTIAL_ROLE_NOT_FOUND;
  if (foundUsers.length !== userIds.length) return CREDENTIAL_USER_NOT_FOUND;
  return undefined;
}

/**
 * 使用者を入れる文。件数に関わらず JSON 1つをバインドする1文にする。
 *
 * @param credentialId 作成時は直前の INSERT で作った行の id を引く SQL 式を渡す
 * @param condition 行を入れる条件
 */
export function insertCredentialUsers(
  db: Db,
  credentialId: number | SQL,
  userIds: readonly number[],
  condition?: SQL,
) {
  // drizzle は表の定義順にすべての列を並べるので、SELECT も同じ順にする
  return db.insert(domainCredentialUsers).select(sql`
    SELECT ${credentialId}, value
    FROM json_each(${JSON.stringify(userIds)})
    ${condition ? sql`WHERE ${condition}` : sql``}
  `);
}
