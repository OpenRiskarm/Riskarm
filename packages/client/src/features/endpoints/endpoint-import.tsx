import {
  type EndpointImportItem,
  type EndpointParameter,
  endpointImportItemSchema,
  endpointKey,
  httpMethodValues,
  PARAMETER_LOCATION_LABELS,
  toStoredOrigin,
} from "@riskarm/shared";
import {
  fromZodResult,
  type RowValidation,
} from "../../shared/components/import-wizard/import-preview";
import type { ImportColumn } from "../../shared/components/import-wizard/types";
import type { ImportedEndpoint } from "./importers";
import { mergeParameters } from "./importers/concrete-requests";

export const formatParameters = (parameters: readonly EndpointParameter[]): string =>
  parameters
    .map((p) => `${p.name}（${PARAMETER_LOCATION_LABELS[p.in]}${p.required ? "・必須" : ""}）`)
    .join(", ");

export const ENDPOINT_IMPORT_COLUMNS: ImportColumn<ImportedEndpoint>[] = [
  {
    id: "method",
    header: "メソッド",
    editable: true,
    order: httpMethodValues,
    className: "w-28",
  },
  { id: "path", header: "パス", editable: true },
  { id: "origin", header: "オリジン", editable: true },
  { id: "description", header: "説明", editable: true },
  {
    id: "parameters",
    header: "パラメータ",
    render: (draft) => (
      <span className="text-text-secondary">{formatParameters(draft.parameters)}</span>
    ),
  },
];

/**
 * サーバーと同じスキーマで検証し、オリジンを保存する形（ドメインの URL と同じなら空）にそろえる。
 * そろえた値でキーを作るので、既存の行との重複を DB の判定と同じに見分けられる。
 */
export const validateImportedEndpoint =
  (domainUrl: string) =>
  (draft: ImportedEndpoint): RowValidation<EndpointImportItem> => {
    const validation = fromZodResult(endpointImportItemSchema.safeParse(draft));
    return "value" in validation
      ? {
          value: {
            ...validation.value,
            origin: toStoredOrigin(validation.value.origin, domainUrl),
          },
        }
      : validation;
  };

/**
 * インポートするファイル内で、保存する形（ドメインの URL と同じオリジンは空）にしたとき同じになる行をまとめ、
 * パラメータは和集合にする。`{{baseUrl}}/login` と `https://<ドメイン>/login?x=1` が混ざる場合など。
 */
export function mergeByStoredKey(
  endpoints: readonly ImportedEndpoint[],
  domainUrl: string,
): ImportedEndpoint[] {
  const byKey = new Map<string, ImportedEndpoint>();
  for (const endpoint of endpoints) {
    const stored = { ...endpoint, origin: toStoredOrigin(endpoint.origin, domainUrl) };
    const key = endpointKey(stored);
    const existing = byKey.get(key);
    if (existing) {
      existing.parameters = mergeParameters(existing.parameters, stored.parameters);
      existing.description ||= stored.description;
    } else {
      byKey.set(key, stored);
    }
  }
  return [...byKey.values()];
}

export const importedEndpointKeys = (endpoint: EndpointImportItem): string[] => [
  endpointKey(endpoint),
];
