import { ClipboardCheck, type LucideIcon, SearchCheck } from "lucide-react";

/** サイドバーとユーザーの行のメニューの両方から移る画面のアイコン。両方でここのアイコンを使う */
export const PageIcons = {
  assignedTestItems: ClipboardCheck,
  reviews: SearchCheck,
} as const satisfies Record<string, LucideIcon>;
