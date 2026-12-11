import { formatFileSize, MAX_SCAN_FILE_SIZE, type ScanRunFile } from "@riskarm/shared";
import type React from "react";
import { useState } from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { IconButton } from "../../../shared/components/button";
import { FileDropZone } from "../../../shared/components/file-drop-zone";
import { SectionHeading } from "../../../shared/components/section-heading";
import { errorBoxClass, labelTextClass } from "../../../shared/components/styles";
import { useConfirmDelete } from "../../../shared/hooks/use-confirm-delete-action";
import { useAuth } from "../../auth/auth-context";
import {
  useDeleteScanFileMutation,
  useDownloadScanFileMutation,
  useInvalidateScanRuns,
  useUploadingFile,
  useUploadScanFileMutation,
} from "../use-scan-runs";

interface ScanRunFilesProps {
  domainId: number;
  runId: number;
  files: readonly ScanRunFile[];
  /** 添付できるか（削除済みのドメインでは見るだけ） */
  canUpload: boolean;
  /** 記録の作成者か管理者。どのファイルも削除できる（それ以外の人は自分が添付したものだけ） */
  canDelete: boolean;
}

/** 実行結果のファイル。形式は問わず、ダウンロードして見る */
export const ScanRunFiles: React.FC<ScanRunFilesProps> = ({
  domainId,
  runId,
  files,
  canUpload,
  canDelete,
}) => {
  const confirmDelete = useConfirmDelete();
  const { user } = useAuth();
  const upload = useUploadScanFileMutation();
  const invalidate = useInvalidateScanRuns(domainId);
  const remove = useDeleteScanFileMutation(domainId);
  const download = useDownloadScanFileMutation();
  const uploadingFile = useUploadingFile(runId);
  const [rejected, setRejected] = useState<string[]>([]);
  const [result, setResult] = useState("");

  // 1件ずつ送る。まとめて送ると Worker の同時リクエストと R2 の書き込みが重なる
  const uploadAll = async (chosen: File[]) => {
    const tooLarge = chosen.filter((file) => file.size > MAX_SCAN_FILE_SIZE);
    setRejected(tooLarge.map((file) => file.name));
    setResult("");
    let succeeded = 0;
    let failed = 0;
    try {
      for (const file of chosen) {
        if (file.size > MAX_SCAN_FILE_SIZE) continue;
        try {
          await upload.mutateAsync({ runId, file });
          succeeded += 1;
        } catch (error) {
          // 通知は mutation の meta が出す。残りのファイルは続けて送る
          console.error("スキャン結果のファイルを添付できませんでした", file.name, error);
          failed += 1;
        }
      }
    } finally {
      // 送ったものが無ければ一覧は変わらないので、取り直さない
      if (succeeded + failed > 0) await invalidate();
    }
    if (succeeded + failed > 0) {
      setResult(
        failed > 0
          ? `${succeeded} 件を添付し、${failed} 件は添付できませんでした`
          : `${succeeded} 件を添付しました`,
      );
    }
  };

  return (
    <section aria-labelledby={`scan-run-${runId}-files`} className="flex flex-col gap-2">
      <SectionHeading id={`scan-run-${runId}-files`} className={labelTextClass}>
        ファイル
      </SectionHeading>
      {files.length === 0 ? (
        <p className="text-sm text-text-secondary">ファイルはまだありません。</p>
      ) : (
        <ul className="divide-y divide-border border border-border">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 break-all">{file.filename}</span>
              <span className="shrink-0 tabular-nums text-text-secondary">
                {formatFileSize(file.size)}
              </span>
              <IconButton
                icon={ActionIcons.download}
                label={`${file.filename} をダウンロード`}
                pending={download.isPending && download.variables?.file.id === file.id}
                onClick={() => download.mutate({ runId, file })}
              />
              {canUpload && (canDelete || file.uploadedByUserId === user?.id) && (
                <IconButton
                  icon={ActionIcons.delete}
                  label={`${file.filename} を削除`}
                  className="hover:text-danger-text"
                  pending={remove.isPending && remove.variables?.file.id === file.id}
                  onClick={() =>
                    confirmDelete({
                      title: `ファイル「${file.filename}」を削除してもよろしいですか？`,
                      irreversible: true,
                      onConfirm: () => remove.mutate({ runId, file }),
                    })
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {rejected.length > 0 && (
        <p role="alert" className={`${errorBoxClass} text-sm`}>
          上限（{formatFileSize(MAX_SCAN_FILE_SIZE)}）を超えるため添付できません:{" "}
          {rejected.join("、")}
        </p>
      )}
      {canUpload && (
        <>
          <FileDropZone multiple disabled={uploadingFile !== undefined} onFiles={uploadAll} />
          {/* 読み上げられるよう、領域は常に置いて文だけを変える */}
          <p role="status" className="text-sm text-text-secondary">
            {uploadingFile ? `「${uploadingFile.name}」を添付しています` : result}
          </p>
        </>
      )}
    </section>
  );
};
