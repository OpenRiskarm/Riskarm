import { UNASSIGNED_ASSIGNEE } from "@riskarm/shared";

/** 担当の選択肢の値。未割当は検索の条件の URL と同じ "none" にする */
export const assigneeValue = (userId: number | null) =>
  userId === null ? UNASSIGNED_ASSIGNEE : String(userId);

export const assigneeIdOf = (value: string) =>
  value === UNASSIGNED_ASSIGNEE ? null : Number(value);

/** 先頭に未割当を置いた担当の選択肢 */
export const assigneeOptions = (users: readonly { id: number; label: string }[]) => [
  { value: UNASSIGNED_ASSIGNEE, label: "未割当" },
  ...users.map((user) => ({ value: String(user.id), label: user.label })),
];
