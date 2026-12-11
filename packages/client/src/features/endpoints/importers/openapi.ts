import {
  type EndpointParameter,
  EndpointSource,
  normalizeEndpointPath,
  normalizeOrigin,
  type ParameterLocation,
  parameterLocationValues,
} from "@riskarm/shared";
import { ExclusionCounter } from "../../../shared/components/import-wizard/types";
import { isRecord } from "../../../shared/utils/is-record";
import { mergeParameters } from "./concrete-requests";
import type { EndpointImporter, ImportedEndpoint } from "./types";

const OPERATION_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

const isParameterLocation = (value: unknown): value is ParameterLocation =>
  (parameterLocationValues as readonly unknown[]).includes(value);

const toParameters = (value: unknown): EndpointParameter[] =>
  (Array.isArray(value) ? value : []).flatMap((p) =>
    isRecord(p) && typeof p.name === "string" && p.name && isParameterLocation(p.in)
      ? [{ name: p.name, in: p.in, required: p.required === true }]
      : [],
  );

/** 本文の最上位のプロパティ。メディアタイプは定義の先頭のものを使う */
function bodyParameters(requestBody: unknown): EndpointParameter[] {
  if (!isRecord(requestBody) || !isRecord(requestBody.content)) return [];
  const [media] = Object.values(requestBody.content);
  const schema = isRecord(media) ? media.schema : undefined;
  if (!isRecord(schema) || !isRecord(schema.properties)) return [];
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  return Object.keys(schema.properties).map((name) => ({
    name,
    in: "body" as const,
    required: required.has(name),
  }));
}

/**
 * servers[0] の URL を、変数を既定値で置き換えてからオリジンとパスの前置きに分ける。
 * 相対 URL（`/api` など）はオリジンを持たない（ドメインの URL を使う）。
 */
function serverBase(servers: unknown, withOrigin: boolean): { origin: string; prefix: string } {
  const [server] = Array.isArray(servers) ? servers : [];
  if (!isRecord(server) || typeof server.url !== "string") return { origin: "", prefix: "" };
  const variables = isRecord(server.variables) ? server.variables : {};
  const url = server.url.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    const variable = variables[name];
    return isRecord(variable) && variable.default != null ? String(variable.default) : match;
  });
  // プロトコル相対（`//api.example.com/v1`）は https とみなす
  const absolute = url.startsWith("//") ? `https:${url}` : url;
  const origin = normalizeOrigin(absolute);
  if (origin === null) {
    return { origin: "", prefix: url.startsWith("/") ? url : "" };
  }
  return { origin: withOrigin ? origin : "", prefix: new URL(absolute).pathname };
}

/** 最も内側で定義された servers（操作 → パス → 文書の順。OpenAPI の上書きの規則） */
const innermostServers = (...candidates: unknown[]) =>
  candidates.find((servers) => Array.isArray(servers) && servers.length > 0);

/** dereference の後も $ref が残っていれば、参照先を解決できなかった */
const isUnresolvedRef = (value: Record<string, unknown>) => typeof value.$ref === "string";

function toEndpoints(
  document: Record<string, unknown>,
  withOrigin: boolean,
  excluded: ExclusionCounter,
): ImportedEndpoint[] {
  const paths = isRecord(document.paths) ? document.paths : {};

  return Object.entries(paths).flatMap(([path, item]) => {
    if (!isRecord(item)) return [];
    if (isUnresolvedRef(item)) {
      excluded.add("参照を解決できない", { path, $ref: item.$ref });
      return [];
    }
    const shared = toParameters(item.parameters);
    return OPERATION_METHODS.flatMap((method): ImportedEndpoint[] => {
      const operation = item[method];
      if (!isRecord(operation)) return [];
      if (isUnresolvedRef(operation)) {
        excluded.add("参照を解決できない", { path, method, $ref: operation.$ref });
        return [];
      }
      const { origin, prefix } = serverBase(
        innermostServers(operation.servers, item.servers, document.servers),
        withOrigin,
      );
      // 操作の parameters はパスの parameters を上書きする（OpenAPI の規則）
      const parameters = mergeParameters(
        mergeParameters(toParameters(operation.parameters), shared),
        bodyParameters(operation.requestBody),
      );
      const description = [operation.summary, operation.operationId].find(
        (value): value is string => typeof value === "string" && value.trim() !== "",
      );
      return [
        {
          origin,
          method: method.toUpperCase(),
          path: normalizeEndpointPath(`${prefix}/${path}`),
          description: description ?? "",
          parameters,
          source: EndpointSource.OPENAPI,
        },
      ];
    });
  });
}

export const openApiImporter: EndpointImporter = {
  id: EndpointSource.OPENAPI,
  label: "OpenAPI 3.x / Swagger 2.0",
  accept: ".json,.yaml,.yml",
  detect: (text) => /^\s*\{?\s*["']?(openapi|swagger)["']?\s*:/m.test(text.slice(0, 5000)),
  parse: async (text) => {
    // 定義の解析器は大きいので、OpenAPI をインポートするときだけ読み込む
    const { dereference, normalize, upgrade } = await import("@scalar/openapi-parser");
    let upgraded: ReturnType<typeof upgrade>;
    // Swagger 2.0 で schemes が無いと、変換後の servers は http になる。
    // 実際のスキームは分からないので、オリジンはドメインの URL に任せる
    let withOrigin = true;
    try {
      const original = normalize(text);
      withOrigin = !(isRecord(original) && "swagger" in original && !("schemes" in original));
      upgraded = upgrade(original);
    } catch (error) {
      throw new Error("OpenAPI / Swagger の定義を読み取れません", { cause: error });
    }
    if (!upgraded.specification) {
      throw new Error("OpenAPI / Swagger の定義を読み取れません");
    }
    const { schema, errors } = dereference(upgraded.specification);
    if (!isRecord(schema)) {
      const reasons = errors?.map((error) => error.message).join(" / ");
      throw new Error(`OpenAPI の参照（$ref）を解決できません${reasons ? `: ${reasons}` : ""}`);
    }
    if (errors && errors.length > 0) {
      // 解決できない参照があっても、パスとメソッドは読み取れるのでインポートは続ける
      console.warn("OpenAPI の一部の参照（$ref）を解決できませんでした", errors);
    }
    const excluded = new ExclusionCounter();
    const rows = toEndpoints(schema, withOrigin, excluded);
    return { rows, excluded: excluded.list() };
  },
};
