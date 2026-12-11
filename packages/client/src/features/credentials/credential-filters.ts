import type { CredentialResponse } from "@riskarm/shared";
import { includesText } from "../../shared/utils/includes-text";

/** アカウントの表の列の検索の値。空文字は条件なし。アカウントはドメインの分をまとめて読むので、画面で検索する */
export interface CredentialFilters {
  /** ロールの id。NO_ROLE はロールの無いアカウント */
  role: string;
  /** ユーザー名の部分一致 */
  username: string;
  /** 使用者の名前の部分一致。userId とは同時に持たない */
  user: string;
  /** 候補から選んだ使用者の id */
  userId: string;
}

/** ロールの検索欄で「ロールなし」を表す値 */
export const NO_ROLE = "none";

/** 条件にすべて合うアカウント */
export const filterCredentials = (
  credentials: readonly CredentialResponse[],
  { role, username, user, userId }: CredentialFilters,
): CredentialResponse[] =>
  credentials.filter(
    (credential) =>
      (!role ||
        (role === NO_ROLE ? credential.role === null : String(credential.role?.id) === role)) &&
      (!username || includesText(credential.username, username)) &&
      (!user || credential.users.some((u) => includesText(u.username, user))) &&
      (!userId || credential.users.some((u) => String(u.id) === userId)),
  );

/** ロールの検索欄の選択肢。一覧のアカウントに付いたロールを作成の順（id）に並べ、ロールの無いアカウントがあれば先頭に置く */
export const credentialRoleOptions = (credentials: readonly CredentialResponse[]) => {
  const roles = new Map<number, string>();
  for (const { role } of credentials) {
    if (role) roles.set(role.id, role.deleted ? `${role.name}（削除済み）` : role.name);
  }
  return [
    ...(credentials.some((credential) => credential.role === null)
      ? [{ value: NO_ROLE, label: "なし" }]
      : []),
    ...[...roles].sort(([a], [b]) => a - b).map(([id, label]) => ({ value: String(id), label })),
  ];
};
