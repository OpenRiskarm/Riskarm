import { endpointLabel } from "@riskarm/shared";
import type React from "react";

/** 診断項目の対象。エンドポイントと遷移フローのどちらか一方が null */
interface TestItemTarget {
  endpoint: { method: string; origin: string; path: string } | null;
  flow: { name: string } | null;
}

/** 表の行などの短い表示。エンドポイントは「METHOD path」、遷移フローは名前 */
export const targetText = ({ endpoint, flow }: TestItemTarget): string =>
  endpoint ? `${endpoint.method} ${endpoint.path}` : (flow?.name ?? "");

/** 読み上げとパネルの表示。エンドポイントはオリジンを含める */
export const targetLabel = ({ endpoint, flow }: TestItemTarget): string =>
  endpoint ? endpointLabel(endpoint) : (flow?.name ?? "");

/**
 * 表のセル。エンドポイントは等幅で「METHOD path」、遷移フローは名前。
 * wideTruncatedColumnMeta の列では 1 行で省略し、全文を title で示す
 */
export const TargetCell: React.FC<{ item: TestItemTarget }> = ({ item }) =>
  item.endpoint ? <span className="font-mono text-xs">{targetText(item)}</span> : targetText(item);

/** 診断項目の表の診断観点の列。幅を固定して 1 行で省略し、残りの幅を対象の列に渡す */
export const perspectiveColumnMeta = { className: "w-80", truncate: true };

/** 対象の検索欄の値。エンドポイントと遷移フローの ID が重ならないよう種類を前に付ける */
export const ENDPOINT_PREFIX = "endpoint:";
export const FLOW_PREFIX = "flow:";
export const targetIdOf = (value: string, prefix: string) =>
  value.startsWith(prefix) ? Number(value.slice(prefix.length)) : null;

/** 対象の検索欄の選択肢。エンドポイント、遷移フローの順 */
export const targetFilterOptions = (
  endpoints: readonly { id: number; label: string }[] | undefined,
  flows: readonly { id: number; name: string }[] | undefined,
) => [
  ...(endpoints ?? []).map((option) => ({
    value: `${ENDPOINT_PREFIX}${option.id}`,
    label: option.label,
  })),
  ...(flows ?? []).map((flow) => ({ value: `${FLOW_PREFIX}${flow.id}`, label: flow.name })),
];
