import type {
  ReportConfigResponse,
  UpdateReportConfigInput,
  VulnerabilityListColumns,
  VulnerabilityListResponse,
} from "@riskarm/shared";
import { apiFetch, apiFetchBlob } from "../../shared/api/client";
import type { FindingReportData, FullReportData } from "./types";

export async function fetchDomainReportApi(domainId: number): Promise<FullReportData> {
  return apiFetch<FullReportData>(`/api/reports/domains/${domainId}`);
}

export async function fetchFindingReportApi(findingId: number): Promise<FindingReportData> {
  return apiFetch<FindingReportData>(`/api/reports/findings/${findingId}`);
}

export async function fetchDomainReportPdfApi(domainId: number): Promise<Blob> {
  return apiFetchBlob(`/api/reports/domains/${domainId}/pdf`);
}

export async function fetchFindingReportPdfApi(findingId: number): Promise<Blob> {
  return apiFetchBlob(`/api/reports/findings/${findingId}/pdf`);
}

/** 報告書の Markdown。本文の画像は素の URL のまま（zip にするときに 1 枚ずつ取得する） */
export async function fetchDomainReportMarkdownApi(domainId: number): Promise<string> {
  return (await apiFetchBlob(`/api/reports/domains/${domainId}/markdown`)).text();
}

export async function fetchFindingReportMarkdownApi(findingId: number): Promise<string> {
  return (await apiFetchBlob(`/api/reports/findings/${findingId}/markdown`)).text();
}

export async function fetchAttachmentApi(key: string): Promise<Blob> {
  return apiFetchBlob(`/api/attachments/${key}`);
}

export async function fetchReportConfigApi(domainId: number): Promise<ReportConfigResponse> {
  return apiFetch<ReportConfigResponse>(`/api/domains/${domainId}/report-config`);
}

export async function updateReportConfigApi(
  domainId: number,
  input: UpdateReportConfigInput,
): Promise<ReportConfigResponse> {
  return apiFetch<ReportConfigResponse>(`/api/domains/${domainId}/report-config`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/** 出力の形式のクエリ。標準は付けない */
const columnsQuery = (columns: VulnerabilityListColumns) =>
  columns === "basic" ? "" : `?columns=${columns}`;

/** 行はどちらの形式でもすべての項目を持つので、形式を変えても取得し直さない */
export async function fetchVulnerabilityListApi(
  domainId: number,
): Promise<VulnerabilityListResponse> {
  return apiFetch<VulnerabilityListResponse>(`/api/reports/domains/${domainId}/vulnerabilities`);
}

/** 脆弱性リストのファイル。format は PDF・CSV・Markdown */
export async function fetchVulnerabilityListFileApi(
  domainId: number,
  format: "pdf" | "csv" | "markdown",
  columns: VulnerabilityListColumns,
): Promise<Blob> {
  return apiFetchBlob(
    `/api/reports/domains/${domainId}/vulnerabilities/${format}${columnsQuery(columns)}`,
  );
}
