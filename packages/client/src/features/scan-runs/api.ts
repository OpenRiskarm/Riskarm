import type {
  BulkDeleteResponse,
  ScanRunFile,
  ScanRunInput,
  ScanRunResponse,
  UpdateScanRunInput,
} from "@riskarm/shared";
import { postBulkIds } from "../../shared/api/bulk-undo";
import { apiFetch, apiFetchBlob } from "../../shared/api/client";

export async function fetchScanRunsApi(
  domainId: number,
  filter: { endpointId?: number } = {},
): Promise<ScanRunResponse[]> {
  const search = filter.endpointId === undefined ? "" : `?endpointId=${filter.endpointId}`;
  return apiFetch<ScanRunResponse[]>(`/api/domains/${domainId}/scan-runs${search}`);
}

export async function fetchScanRunApi(id: number): Promise<ScanRunResponse> {
  return apiFetch<ScanRunResponse>(`/api/scan-runs/${id}`);
}

export async function fetchScanToolsApi(): Promise<string[]> {
  return apiFetch<string[]>("/api/scan-runs/tools");
}

export async function createScanRunApi(
  domainId: number,
  params: ScanRunInput,
): Promise<ScanRunResponse> {
  return apiFetch<ScanRunResponse>(`/api/domains/${domainId}/scan-runs`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function updateScanRunApi(
  id: number,
  params: UpdateScanRunInput,
): Promise<ScanRunResponse> {
  return apiFetch<ScanRunResponse>(`/api/scan-runs/${id}`, {
    method: "PUT",
    body: JSON.stringify(params),
  });
}

export async function deleteScanRunApi(id: number): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/scan-runs/${id}`, { method: "DELETE" });
}

/** 本文にファイルそのものを送る。サーバーが R2 へストリームで書き込むため multipart にしない */
export async function uploadScanFileApi(runId: number, file: File): Promise<ScanRunFile> {
  return apiFetch<ScanRunFile>(
    `/api/scan-runs/${runId}/files?name=${encodeURIComponent(file.name)}`,
    {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    },
  );
}

export async function downloadScanFileApi(runId: number, fileId: number): Promise<Blob> {
  return apiFetchBlob(`/api/scan-runs/${runId}/files/${fileId}`);
}

export async function deleteScanFileApi(
  runId: number,
  fileId: number,
): Promise<{ success: boolean; id: number }> {
  return apiFetch<{ success: boolean; id: number }>(`/api/scan-runs/${runId}/files/${fileId}`, {
    method: "DELETE",
  });
}

export const bulkDeleteScanRunsApi = (ids: readonly number[]) =>
  postBulkIds<BulkDeleteResponse>("/api/scan-runs/bulk/delete", ids);
