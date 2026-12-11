import { FINDING_STATUS_LABELS, type FindingStatus } from "@riskarm/shared";
import type React from "react";
import { StatusLabel } from "../status-label";

interface StatusBadgeProps {
  status: FindingStatus;
  className?: string;
}

/** Finding の進捗の色。目印は点にする */
const statusColors: Record<FindingStatus, { text: string; dot: string }> = {
  NOT_STARTED: { text: "text-status-not-started-text", dot: "bg-status-not-started" },
  WIP: { text: "text-status-wip-text", dot: "bg-status-wip" },
  COMPLETED: { text: "text-status-completed-text", dot: "bg-status-completed" },
  REVIEWED: { text: "text-status-reviewed-text", dot: "bg-status-reviewed" },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = "" }) => (
  <StatusLabel
    label={FINDING_STATUS_LABELS[status]}
    tone={statusColors[status].text}
    mark={{ dot: statusColors[status].dot }}
    className={className}
  />
);
