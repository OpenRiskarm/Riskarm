/**
 * 診断期間は「日」の粒度しか持たない（保存形式は YYYY-MM-DD）。
 *
 * Workers に地域ローカル時刻は無く、素の `toISOString()` は UTC になるため、
 * JST の 09:00 より前に登録すると「今日」が前日になってしまう。
 * ユーザーが日本の診断チームである前提で、Asia/Tokyo を明示する。
 */
const TOKYO_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" });

/** 既定の診断期間に使う「今日」(YYYY-MM-DD, JST) */
export function todayInTokyo(now: Date = new Date()): string {
  return TOKYO_DATE.format(now);
}

/**
 * 先頭の YYYY-MM-DD が実在する日付か。
 * 2月30日のような「形式は合っているが存在しない日」を弾く。
 */
export function isValidCalendarDate(val: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(val);
  if (!match) return false;

  const [year, month, day] = match.slice(1).map((v) => Number.parseInt(v, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

/** 先頭の YYYY-MM-DD を報告書の表記（2026年9月1日）にする。日付でなければ空文字 */
export function formatJapaneseDate(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return "";
  const [year, month, day] = match.slice(1).map(Number);
  return `${year}年${month}月${day}日`;
}
