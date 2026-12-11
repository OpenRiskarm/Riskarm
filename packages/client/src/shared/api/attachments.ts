import type { UploadResponse } from "@riskarm/shared";
import { apiFetch } from "./client";

/**
 * 画像を添付ストレージに保存する。返る URL は閲覧用に署名済みで、
 * 本文に埋め込んだまま保存してもサーバー側が署名を取り除く。
 */
export async function uploadAttachmentApi(file: File): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return apiFetch<UploadResponse>("/api/attachments", {
    method: "POST",
    body: formData,
  });
}
