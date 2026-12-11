import type { RevisionListResponse } from "@riskarm/shared";
import { apiFetch } from "../../api/client";

/** apiPath は対象の API（/api/findings/1） */
export function fetchRevisionListApi(apiPath: string): Promise<RevisionListResponse> {
  return apiFetch<RevisionListResponse>(`${apiPath}/revisions`);
}

export function fetchRevisionApi<S>(
  apiPath: string,
  version: number,
): Promise<{ version: number; snapshot: S }> {
  return apiFetch(`${apiPath}/revisions/${version}`);
}
