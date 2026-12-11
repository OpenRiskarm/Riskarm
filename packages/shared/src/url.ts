/** http(s) の URL として解釈できるか。server / client / CSV で判定を揃えるための述語 */
export function isHttpUrl(val: string): boolean {
  try {
    const parsed = new URL(val);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * CSV 列の URL を正規化する。
 *
 * CSV には `example.com` のようなスキーム無しの値が入っていることがあり、
 * そのまま弾くと登録できないので、スキーム無しは https:// を補う。補ってもなお http(s) にならない値だけを不正とする。
 *
 * 画面から1件ずつ登録する経路では補完しない（入力ミスはその場で直せるため）。
 */
export function normalizeHttpUrl(val: string): string | null {
  // `example.com:8080` はスキーム構文としても成立するため、
  // コロンの直後が数字（＝ポート）なら「スキーム無し」として扱う。
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(val);
  const candidate = hasScheme ? val : `https://${val}`;
  if (!isHttpUrl(candidate)) return null;

  // href を返して正規化する（`//evil.com` や未エンコード文字をそのまま保存しない）
  const parsed = new URL(candidate);
  return parsed.hostname ? parsed.href : null;
}
