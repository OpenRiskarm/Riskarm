import type React from "react";

/**
 * 行や名前の横に添える、状態を示す小さなラベル。
 * 選択中・ホバーの行とサイドバーの選択中の項目（selected・row-hover）の背景に紛れないよう、それらと明るさの離れた面にする
 */
const Badge: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex shrink-0 items-center rounded-sm bg-surface-active px-2 text-xs font-medium whitespace-nowrap text-text-primary">
    {children}
  </span>
);

/** 管理者の権限を持つことを示すバッジ */
export const AdminBadge: React.FC = () => (
  <span className="inline-flex shrink-0 items-center rounded-sm border border-accent-strong px-1.5 text-xs font-medium whitespace-nowrap text-accent-strong">
    管理者
  </span>
);

/** 読み取り専用であることを示すバッジ */
export const ReadOnlyBadge: React.FC = () => <Badge>読み取り専用</Badge>;

/** 削除済みの行や列に添えるバッジ */
export const DeletedBadge: React.FC = () => <Badge>削除済み</Badge>;

/** テンプレートの挿入で入力済みの値を置き換える欄に添えるバッジ */
export const OverwriteBadge: React.FC = () => <Badge>上書き</Badge>;
