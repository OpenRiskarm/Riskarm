import type { ReportConfigResponse, UpdateReportConfigInput } from "@riskarm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { writeSavedData } from "../../shared/api/write-saved-data";
import { toast } from "../../shared/components/toast";
import { saveBlob } from "../../shared/utils/save-blob";
import {
  fetchAttachmentApi,
  fetchDomainReportApi,
  fetchFindingReportApi,
  fetchReportConfigApi,
  fetchVulnerabilityListApi,
  updateReportConfigApi,
} from "./api";

const reportsKeys = {
  domain: (domainId: number) => ["reports", "domain", domainId] as const,
  finding: (findingId: number) => ["reports", "finding", findingId] as const,
  config: (domainId: number) => ["reports", "config", domainId] as const,
  vulnerabilities: (domainId: number) => ["reports", "vulnerabilities", domainId] as const,
};

export function useDomainReportQuery(domainId: number) {
  return useQuery({
    queryKey: reportsKeys.domain(domainId),
    queryFn: () => fetchDomainReportApi(domainId),
    enabled: !Number.isNaN(domainId) && domainId > 0,
  });
}

export function useVulnerabilityListQuery(domainId: number) {
  return useQuery({
    queryKey: reportsKeys.vulnerabilities(domainId),
    queryFn: () => fetchVulnerabilityListApi(domainId),
    enabled: !Number.isNaN(domainId) && domainId > 0,
  });
}

export function useFindingReportQuery(findingId: number) {
  return useQuery({
    queryKey: reportsKeys.finding(findingId),
    queryFn: () => fetchFindingReportApi(findingId),
    enabled: !Number.isNaN(findingId) && findingId > 0,
  });
}

export type ReportFileSource = {
  fetchFile: () => Promise<Blob>;
  filename: string;
};

/** サーバーで作ったファイルを取得してブラウザに保存させる */
export function useReportFileDownload(
  { fetchFile, filename }: ReportFileSource,
  errorMessage: string,
) {
  return useMutation({
    mutationFn: fetchFile,
    onSuccess: (blob) => saveBlob(blob, filename),
    meta: { errorMessage },
  });
}

/** Markdown と画像の zip をブラウザで作る。含められなかった画像があれば保存の前に知らせる */
export function markdownArchiveSource(
  fetchMarkdown: () => Promise<string>,
  filename: string,
): ReportFileSource {
  return {
    filename,
    fetchFile: async () => {
      // zip の作成（fflate）は保存するときに初めて読み込む
      const { buildMarkdownArchive } = await import("./markdown-archive");
      const { blob, missing } = await buildMarkdownArchive(
        await fetchMarkdown(),
        fetchAttachmentApi,
      );
      if (missing.length > 0) {
        toast.warning(`画像 ${missing.length} 件を含められませんでした`, {
          description: "本文が参照する画像がストレージにありません",
        });
      }
      return blob;
    },
  };
}

export function useReportConfigQuery(domainId: number) {
  return useQuery({
    queryKey: reportsKeys.config(domainId),
    queryFn: () => fetchReportConfigApi(domainId),
    enabled: !Number.isNaN(domainId) && domainId > 0,
  });
}

/** 保存したら、その構成で作る報告書のデータも取り直す */
export function useUpdateReportConfigMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateReportConfigInput) => updateReportConfigApi(domainId, input),
    // 保存の結果は設定の画面の保存の行に、version の競合はフォームの上に出す
    meta: { errorMessage: "報告書の設定の保存に失敗しました", handledErrorStatuses: [409] },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: reportsKeys.domain(domainId) });
      return writeSavedData<ReportConfigResponse>(
        queryClient,
        reportsKeys.config(domainId),
        updated,
      );
    },
  });
}
