import type { ScanRunFile, ScanRunInput, UpdateScanRunInput } from "@riskarm/shared";
import {
  hashKey,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { bulkDeleteMeta } from "../../shared/api/bulk-undo";
import { removeDeletedQueries } from "../../shared/api/query-client";
import { scanRunsKeys } from "../../shared/api/query-keys";
import { saveBlob } from "../../shared/utils/save-blob";
import {
  bulkDeleteScanRunsApi,
  createScanRunApi,
  deleteScanFileApi,
  deleteScanRunApi,
  downloadScanFileApi,
  fetchScanRunApi,
  fetchScanRunsApi,
  fetchScanToolsApi,
  updateScanRunApi,
  uploadScanFileApi,
} from "./api";

export function useScanRunsQuery(domainId: number, endpointId?: number) {
  return useQuery({
    queryKey: scanRunsKeys.list(domainId, endpointId),
    queryFn: () => fetchScanRunsApi(domainId, { endpointId }),
  });
}

export function useScanRunQuery(domainId: number, id: number) {
  return useQuery({
    queryKey: scanRunsKeys.detail(domainId, id),
    queryFn: () => fetchScanRunApi(id),
    enabled: Number.isInteger(id) && id > 0,
  });
}

/** 入力候補はドメインをまたいで集めるので読む行が多い。追加・更新で無効にするまで取り直さない */
export function useScanToolsQuery() {
  return useQuery({
    queryKey: scanRunsKeys.tools(),
    queryFn: fetchScanToolsApi,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useInvalidateScanRuns(domainId: number) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: scanRunsKeys.domain(domainId) });
}

export function useCreateScanRunMutation(domainId: number) {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateScanRuns(domainId);
  return useMutation({
    mutationFn: (params: ScanRunInput) => createScanRunApi(domainId, params),
    meta: {
      successMessage: "スキャン記録を追加しました",
      errorMessage: "スキャン記録の追加に失敗しました",
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: scanRunsKeys.tools() });
      return invalidate();
    },
  });
}

export function useUpdateScanRunMutation(domainId: number) {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateScanRuns(domainId);
  return useMutation({
    mutationFn: ({ id, params }: { id: number; params: UpdateScanRunInput }) =>
      updateScanRunApi(id, params),
    // 保存の結果はフォームの下端に出す（useSaveResultStatus）
    meta: {
      errorMessage: "スキャン記録の更新に失敗しました",
      handledErrorStatuses: [409],
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: scanRunsKeys.tools() });
      return invalidate();
    },
  });
}

export function useDeleteScanRunMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteScanRunApi(id),
    meta: {
      successMessage: "スキャン記録を削除しました",
      errorMessage: "スキャン記録の削除に失敗しました",
    },
    onSuccess: (_data, id) => {
      const deletedKey = scanRunsKeys.detail(domainId, id);
      // パネルは削除の後に閉じ、詳細画面は一覧へ移る
      removeDeletedQueries(queryClient, deletedKey, { leavesPage: true });
      // 記録が無くなったツールを入力候補から外す
      queryClient.invalidateQueries({ queryKey: scanRunsKeys.tools() });
      // 詳細画面を離れるまで残る削除した記録は、取り直すと 404 になるので無効化から外す
      return queryClient.invalidateQueries({
        queryKey: scanRunsKeys.domain(domainId),
        predicate: (query) => query.queryHash !== hashKey(deletedKey),
      });
    },
  });
}

/** 対象の記録は変数で渡す。パネルで別の記録を開いても、送信中のファイルの宛先を変えない */
type FileVariables = { runId: number; file: ScanRunFile };

type UploadVariables = { runId: number; file: File };

/**
 * 記録に送信中のファイル。パネルで別の記録を開いてから戻っても、送信中であることを示せるよう
 * コンポーネントの状態に持たず、mutation のキャッシュから引く
 */
export function useUploadingFile(runId: number): File | undefined {
  const pending = useMutationState({
    filters: { mutationKey: scanRunsKeys.upload(), status: "pending" },
    select: (mutation) => mutation.state.variables as UploadVariables | undefined,
  });
  return pending.find((variables) => variables?.runId === runId)?.file;
}

/**
 * 1件ずつの添付。一覧の取り直しは呼び出し側がまとめて行う（ファイルごとに一覧を読むと D1 の読み取りが増える）
 */
export function useUploadScanFileMutation() {
  return useMutation({
    mutationKey: scanRunsKeys.upload(),
    mutationFn: ({ runId, file }: UploadVariables) => uploadScanFileApi(runId, file),
    meta: { errorMessage: "ファイルの添付に失敗しました" },
  });
}

export function useDeleteScanFileMutation(domainId: number) {
  const invalidate = useInvalidateScanRuns(domainId);
  return useMutation({
    mutationFn: ({ runId, file }: FileVariables) => deleteScanFileApi(runId, file.id),
    meta: {
      successMessage: (_result: unknown, { file }: FileVariables) =>
        `「${file.filename}」を削除しました`,
      errorMessage: "ファイルの削除に失敗しました",
    },
    onSuccess: invalidate,
  });
}

export function useDownloadScanFileMutation() {
  return useMutation({
    mutationFn: ({ runId, file }: FileVariables) => downloadScanFileApi(runId, file.id),
    onSuccess: (blob, { file }) => saveBlob(blob, file.filename),
    meta: { errorMessage: "ファイルのダウンロードに失敗しました" },
  });
}

/** 選んだスキャン記録をまとめて削除する。成功の通知は画面側が出す */
export function useBulkDeleteScanRunsMutation(domainId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly number[]) => bulkDeleteScanRunsApi(ids),
    meta: bulkDeleteMeta("スキャン記録"),
    onSuccess: () => {
      // 記録が無くなったツールを入力候補から外す
      queryClient.invalidateQueries({ queryKey: scanRunsKeys.tools() });
      return queryClient.invalidateQueries({ queryKey: scanRunsKeys.domain(domainId) });
    },
  });
}
