const UNSET = "未設定";

/** 日付と日時の日付の部分は同じ書式にする。月・日・時・分は 0 で埋めて桁をそろえる */
const dateParts = { year: "numeric", month: "2-digit", day: "2-digit" } as const;

// YYYY-MM-DD は UTC の 0 時として読むので、UTC で書いて日をずらさない
const dateFormatter = new Intl.DateTimeFormat("ja-JP", { ...dateParts, timeZone: "UTC" });

/** 診断期間などの「日」。サーバは YYYY-MM-DD で保存する */
export function formatDate(dateString?: string | null): string {
  if (!dateString) return UNSET;
  const date = new Date(dateString.slice(0, 10));
  return Number.isNaN(date.getTime()) ? dateString : dateFormatter.format(date);
}

export function formatDateRange(startDate?: string | null, endDate?: string | null): string {
  if (!startDate && !endDate) return UNSET;
  return `${formatDate(startDate)} 〜 ${formatDate(endDate)}`;
}

const dateTimeFormatter = new Intl.DateTimeFormat("ja-JP", {
  ...dateParts,
  hour: "2-digit",
  minute: "2-digit",
});

/** 作成・更新・削除のタイムスタンプ（ISO8601）。ロケールを揃えるため必ずこれを使う */
export function formatDateTime(isoString?: string | null, fallback = "-"): string {
  if (!isoString) return fallback;
  const date = new Date(isoString);
  return Number.isNaN(date.getTime()) ? fallback : dateTimeFormatter.format(date);
}

const timeFormatter = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit" });

/** 保存した時刻など、その日のうちの「HH:MM」 */
export function formatTime(date: Date): string {
  return timeFormatter.format(date);
}
