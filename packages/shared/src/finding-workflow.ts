import type { FindingStatus } from "./enums";

export const progressActionValues = ["next", "prev"] as const;
export type ProgressAction = (typeof progressActionValues)[number];

export function getNextStatus(
  current: FindingStatus,
  action: ProgressAction,
): FindingStatus | null {
  if (action === "next") {
    switch (current) {
      case "NOT_STARTED":
        return "WIP";
      case "WIP":
        return "COMPLETED";
      case "COMPLETED":
        return "REVIEWED";
      case "REVIEWED":
        return null;
    }
  }

  switch (current) {
    case "NOT_STARTED":
      return null;
    case "WIP":
      return "NOT_STARTED";
    case "COMPLETED":
      return "WIP";
    case "REVIEWED":
      return "COMPLETED";
  }
}

export type ProgressRole = "assignee" | "reviewer";

/**
 * 管理者のほかに、その段からその向きへ動かせる役割。動かせない段では空。
 * REVIEWED からの差し戻しだけがレビュアーにも許される。COMPLETED -> WIP は担当者のみ
 */
export function progressRoles(current: FindingStatus, action: ProgressAction): ProgressRole[] {
  if (action === "next") {
    if (current === "NOT_STARTED" || current === "WIP") return ["assignee"];
    if (current === "COMPLETED") return ["reviewer"];
    return [];
  }
  if (current === "REVIEWED") return ["assignee", "reviewer"];
  if (current === "COMPLETED" || current === "WIP") return ["assignee"];
  return [];
}

export function canProgress(
  current: FindingStatus,
  action: ProgressAction,
  currentUser: { id: number; isAdmin: boolean },
  finding: { assignedUserId: number | null; reviewerUserId: number | null },
): boolean {
  if (currentUser.isAdmin) {
    return getNextStatus(current, action) !== null;
  }
  const userIdOf: Record<ProgressRole, number | null> = {
    assignee: finding.assignedUserId,
    reviewer: finding.reviewerUserId,
  };
  return progressRoles(current, action).some(
    (role) => userIdOf[role] !== null && userIdOf[role] === currentUser.id,
  );
}
