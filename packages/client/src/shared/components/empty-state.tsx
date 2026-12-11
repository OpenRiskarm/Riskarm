import type React from "react";

interface EmptyStateProps {
  /** 何が無いか */
  message: React.ReactNode;
  /** 空を埋めるための主な操作 */
  action?: React.ReactNode;
  /** 表の行など、幅いっぱいの枠の中央に置く */
  centered?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ message, action, centered = false }) => (
  <div
    className={`flex flex-col gap-3 text-text-secondary ${centered ? "items-center text-center" : "items-start"}`}
  >
    <p>{message}</p>
    {action}
  </div>
);
