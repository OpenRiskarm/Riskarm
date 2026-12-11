import {
  type EndpointParameter,
  type EndpointSource,
  normalizeEndpointPath,
  normalizeOrigin,
  templatizeIdSegments,
} from "@riskarm/shared";
import { ExclusionCounter, type ParsedRows } from "../../../shared/components/import-wizard/types";
import type { ImportedEndpoint } from "./types";

/** 実際に送られたリクエスト（HAR・Burp・Postman）。url はオリジン無しのパスでもよい */
export interface ConcreteRequest {
  method: string;
  url: string;
  description?: string;
  parameters?: EndpointParameter[];
  /** 応答の種類（HAR の MIME タイプや Burp の mimetype）。静的リソースの判定に使う */
  mimeType?: string;
}

// MIME タイプ（HAR）と Burp の mimetype の語（script, CSS, image, PNG など）
const STATIC_MIME =
  /^(image|font|audio|video)\/|^text\/css|javascript|ecmascript|wasm|^(script|css|image|png|jpe?g|gif|svg|ico|bmp|webp|font|woff2?)$/i;
const STATIC_EXTENSION =
  /\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|wasm)$/i;

/** 画像・スタイル・スクリプトなど、診断対象の API ではない応答 */
function isStaticResource(url: URL, mimeType: string | undefined): boolean {
  return STATIC_MIME.test(mimeType?.trim() ?? "") || STATIC_EXTENSION.test(url.pathname);
}

// パスだけの URL を解釈するための仮のオリジン。結果には残さない
const PLACEHOLDER_BASE = "http://placeholder.invalid";

/**
 * 実リクエストをエンドポイントにまとめる。クエリはパラメータにし、数値と UUID のセグメントは `{id}` にする。
 * メソッド・オリジン・パスが同じリクエストは1件にまとめ、パラメータは和集合にする。
 */
export function fromConcreteRequests(
  requests: ConcreteRequest[],
  source: EndpointSource,
  excluded: ExclusionCounter = new ExclusionCounter(),
): ParsedRows<ImportedEndpoint> {
  const byKey = new Map<string, ImportedEndpoint>();

  for (const request of requests) {
    // `//host/path` はプロトコル相対の URL
    const isPathOnly = request.url.startsWith("/") && !request.url.startsWith("//");
    if (!isPathOnly && !URL.canParse(request.url)) {
      // `OPTIONS *` のリクエスト行など、エンドポイントを表さない値はインポートしない
      excluded.add("URL を解釈できない", request);
      continue;
    }
    const url = new URL(request.url, PLACEHOLDER_BASE);
    const origin = isPathOnly ? "" : normalizeOrigin(url.href);
    // data: や拡張機能の URL などは診断対象の API ではない
    if (origin === null) {
      excluded.add("http(s) 以外の URL", request);
      continue;
    }
    if (isStaticResource(url, request.mimeType)) {
      excluded.add("静的リソース", request.url);
      continue;
    }
    const method = request.method.trim().toUpperCase();
    const path = templatizeIdSegments(normalizeEndpointPath(url.pathname));
    const parameters = [
      ...[...new Set(url.searchParams.keys())].map(
        (name): EndpointParameter => ({ name, in: "query", required: false }),
      ),
      ...(request.parameters ?? []),
    ];

    const key = `${method} ${origin} ${path}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.parameters = mergeParameters(existing.parameters, parameters);
      existing.description ||= request.description ?? "";
      continue;
    }
    byKey.set(key, {
      origin,
      method,
      path,
      description: request.description ?? "",
      parameters: mergeParameters([], parameters),
      source,
    });
  }

  return { rows: [...byKey.values()], excluded: excluded.list() };
}

/** 名前と位置が同じパラメータは先のものを残す */
export function mergeParameters(
  base: EndpointParameter[],
  additions: EndpointParameter[],
): EndpointParameter[] {
  const seen = new Set(base.map((p) => `${p.in}:${p.name}`));
  const merged = [...base];
  for (const parameter of additions) {
    const key = `${parameter.in}:${parameter.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(parameter);
  }
  return merged;
}

/** JSON として読めなければ形式名を添えたエラーにする */
export function parseJson(text: string, formatLabel: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${formatLabel} の JSON を読み取れません`, { cause: error });
  }
}
