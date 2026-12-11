import type { FindingOption } from "@riskarm/shared";
import { apiFetch } from "./client";

// 本文の参照の表示（shared の MarkdownViewer）とエディタの候補で使うので feature の外に置く

export async function fetchFindingOptionsApi(domainId: number): Promise<FindingOption[]> {
  return apiFetch<FindingOption[]>(`/api/domains/${domainId}/findings/options`);
}
