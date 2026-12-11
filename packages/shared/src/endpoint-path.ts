import { isHttpUrl } from "./url";

const NUMERIC_SEGMENT = /^\d+$/;
const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEMPLATE_PARAMETER = /^\{(.+)\}$/;

/**
 * エンドポイントのパスを重複判定に使える形に揃える。
 * クエリとフラグメントを除き、`:id` 形式のパラメータを OpenAPI の `{id}` 形式にし、
 * 先頭のスラッシュを1つ付け、重複スラッシュと末尾スラッシュを除く。
 *
 * @example
 * normalizeEndpointPath("users/:id/?tab=1") // => "/users/{id}"
 */
export function normalizeEndpointPath(path: string): string {
  const [withoutQuery = ""] = path.trim().split(/[?#]/, 1);
  const segments = withoutQuery
    .split("/")
    .filter(Boolean)
    .map((segment) => (/^:.+/.test(segment) ? `{${segment.slice(1)}}` : segment));
  return `/${segments.join("/")}`;
}

/**
 * 数値と UUID のセグメントをパスパラメータに置き換えた候補を返す。
 * HAR などの実リクエストからインポートした `/users/123` を `/users/{id}` にまとめるために使う。
 * 名前は `id`, `id2`, … の順で、パス内の既存パラメータ名と衝突しないものを選ぶ。
 *
 * @example
 * templatizeIdSegments("/users/1/posts/2") // => "/users/{id}/posts/{id2}"
 */
export function templatizeIdSegments(path: string): string {
  const segments = path.split("/");
  const usedNames = new Set(
    segments.flatMap((segment) => TEMPLATE_PARAMETER.exec(segment)?.[1] ?? []),
  );
  const nextName = () => {
    let suffix = 1;
    while (usedNames.has(suffix === 1 ? "id" : `id${suffix}`)) suffix++;
    const name = suffix === 1 ? "id" : `id${suffix}`;
    usedNames.add(name);
    return name;
  };

  return segments
    .map((segment) =>
      NUMERIC_SEGMENT.test(segment) || UUID_SEGMENT.test(segment) ? `{${nextName()}}` : segment,
    )
    .join("/");
}

/**
 * URL からスキーム・ホスト・既定以外のポートだけを取り出し、小文字に揃える。
 *
 * @returns http(s) の URL でなければ null
 * @example
 * normalizeOrigin("HTTPS://Api.Example.com:443/v1") // => "https://api.example.com"
 */
export function normalizeOrigin(url: string): string | null {
  return isHttpUrl(url) ? new URL(url).origin : null;
}

/**
 * 保存するオリジン。ドメインの URL と同じオリジンは空文字（ドメインの URL を使う）にそろえ、
 * 同じエンドポイントが空文字と明示の2通りで登録されないようにする。
 *
 * @param origin 正規化済みのオリジン（{@link normalizeOrigin} の結果か空文字）
 * @example
 * toStoredOrigin("https://example.com", "https://example.com/app") // => ""
 */
export function toStoredOrigin(origin: string, domainUrl: string): string {
  return origin !== "" && origin === normalizeOrigin(domainUrl) ? "" : origin;
}

/**
 * origin が空のエンドポイントに使うオリジン（ドメインの URL のオリジン）。
 * ドメインの URL が URL として読めなければ、その値をそのまま使う。
 */
export function domainOrigin(domainUrl: string | null | undefined): string {
  return domainUrl ? (normalizeOrigin(domainUrl) ?? domainUrl) : "";
}

/** エンドポイントの表記「METHOD origin+path」。origin は補完済みの値を渡す */
export function endpointLabel({
  method,
  origin,
  path,
}: {
  method: string;
  origin: string;
  path: string;
}): string {
  return `${method} ${origin}${path}`;
}

/**
 * 選択肢などに出すエンドポイントの表記。空のオリジンはドメインの URL のオリジンで補う。
 *
 * @example
 * endpointOptionLabel({ method: "GET", origin: "", path: "/a" }, "https://example.com/app") // => "GET https://example.com/a"
 */
export function endpointOptionLabel(
  endpoint: { method: string; origin: string; path: string },
  domainUrl: string | null | undefined,
): string {
  return endpointLabel({ ...endpoint, origin: endpoint.origin || domainOrigin(domainUrl) });
}
