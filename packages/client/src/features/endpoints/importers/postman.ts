import { type EndpointParameter, EndpointSource } from "@riskarm/shared";
import { ExclusionCounter } from "../../../shared/components/import-wizard/types";
import { isRecord } from "../../../shared/utils/is-record";
import { type ConcreteRequest, fromConcreteRequests, parseJson } from "./concrete-requests";
import type { EndpointImporter } from "./types";

const VARIABLE = /\{\{([^{}]+)\}\}/g;
const LEADING_VARIABLE = /^\{\{[^{}]+\}\}/;
// 変数の値に変数を含む場合に備えて数回まで展開する。循環していても止まる
const MAX_RESOLVE_DEPTH = 5;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** コレクションやフォルダの variable を、外側の変数に重ねる（内側が優先） */
function withVariables(
  scope: Record<string, unknown>,
  outer: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const variables = new Map(outer);
  for (const variable of Array.isArray(scope.variable) ? scope.variable : []) {
    if (isRecord(variable) && typeof variable.key === "string" && variable.value != null) {
      variables.set(variable.key, String(variable.value));
    }
  }
  return variables;
}

function resolveVariables(text: string, variables: ReadonlyMap<string, string>): string {
  let resolved = text;
  for (let depth = 0; depth < MAX_RESOLVE_DEPTH; depth++) {
    const next = resolved.replace(VARIABLE, (match, name: string) => variables.get(name) ?? match);
    if (next === resolved) break;
    resolved = next;
  }
  return resolved;
}

/** url はオブジェクトなら raw を優先し、無ければ host・path・query から組み立てる */
function rawUrl(url: unknown): string {
  if (typeof url === "string") return url;
  if (!isRecord(url)) return "";
  if (typeof url.raw === "string") return url.raw;
  const protocol = typeof url.protocol === "string" ? `${url.protocol}://` : "";
  // host は配列（セグメント）でも文字列でもよい
  const host = typeof url.host === "string" ? url.host : strings(url.host).join(".");
  const port = typeof url.port === "string" ? `:${url.port}` : "";
  const path = strings(url.path).join("/");
  const query = (Array.isArray(url.query) ? url.query : [])
    .filter((q) => isRecord(q) && typeof q.key === "string" && !q.disabled)
    .map((q) => `${(q as { key: string }).key}=`)
    .join("&");
  return `${protocol}${host}${port}/${path}${query ? `?${query}` : ""}`;
}

/**
 * スキームやホストに未解決の変数がある URL（`https://{{host}}/x`、`api.{{env}}.com/x`）は、
 * オリジンが分からないのでパスだけを残す（ドメインの URL を使う）。
 */
function stripUnresolvedHost(url: string): string {
  // 先頭の変数を除いた残りが `://host` や `:port` で始まるなら、オリジンの続きなので除く
  const match = /^((?:[a-z][a-z0-9+.-]*:)?\/\/[^/?#]*|:\/\/[^/?#]*|:[^/?#]*|[^/?#]+)(.*)$/i.exec(
    url,
  );
  if (!match || url.startsWith("/")) return url;
  const [, authority = "", rest = ""] = match;
  return /\{\{|^:/.test(authority) ? rest || "/" : url;
}

/**
 * 解決できなかった変数を扱う。先頭の変数（`{{baseUrl}}` など）はオリジンとみなして除き、
 * パスの中の変数はパスパラメータにする。スキームの無いホストは https とみなす。
 */
function toRequestUrl(raw: string): string {
  const withoutOrigin = stripUnresolvedHost(raw.trim().replace(LEADING_VARIABLE, ""));
  const withParams = withoutOrigin.replace(VARIABLE, (_match, name: string) => `:${name.trim()}`);
  if (withParams === "" || withParams.startsWith("/")) return withParams || "/";
  if (withParams.startsWith("?")) return `/${withParams}`;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(withParams) ? withParams : `https://${withParams}`;
}

function bodyParameters(body: unknown): EndpointParameter[] {
  if (!isRecord(body)) return [];
  const fields =
    body.mode === "urlencoded" ? body.urlencoded : body.mode === "formdata" ? body.formdata : [];
  return (Array.isArray(fields) ? fields : []).flatMap((field) =>
    isRecord(field) && typeof field.key === "string" && field.key && !field.disabled
      ? [{ name: field.key, in: "body" as const, required: false }]
      : [],
  );
}

/** フォルダ（item を持つ項目）を辿り、リクエストを平らに並べる */
function* walkItems(
  items: unknown,
  variables: ReadonlyMap<string, string>,
  excluded: ExclusionCounter,
): Generator<ConcreteRequest> {
  for (const item of Array.isArray(items) ? items : []) {
    if (!isRecord(item)) continue;
    if (Array.isArray(item.item)) {
      yield* walkItems(item.item, withVariables(item, variables), excluded);
      continue;
    }
    const request = typeof item.request === "string" ? { url: item.request } : item.request;
    if (!isRecord(request)) continue;
    const raw = rawUrl(request.url).trim();
    if (raw === "") {
      excluded.add("URL が無い", item);
      continue;
    }
    const method = typeof request.method === "string" ? request.method : "GET";
    yield {
      method,
      url: toRequestUrl(resolveVariables(raw, variables)),
      description: typeof item.name === "string" ? item.name : "",
      parameters: bodyParameters(request.body),
    };
  }
}

export const postmanImporter: EndpointImporter = {
  id: EndpointSource.POSTMAN,
  label: "Postman Collection v2.1",
  accept: ".json",
  detect: (text) => /schema\.getpostman\.com|"_postman_id"/.test(text.slice(0, 5000)),
  parse: async (text) => {
    const collection = parseJson(text, "Postman Collection");
    if (!isRecord(collection) || !Array.isArray(collection.item)) {
      throw new Error("Postman Collection の item がありません");
    }
    const excluded = new ExclusionCounter();
    const requests = [...walkItems(collection.item, withVariables(collection), excluded)];
    return fromConcreteRequests(requests, EndpointSource.POSTMAN, excluded);
  },
};
