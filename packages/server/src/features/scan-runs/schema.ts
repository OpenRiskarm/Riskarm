import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const domainScanRunParamSchema = z.object({ domainId: positiveId("domainId") });
export const scanRunIdParamSchema = z.object({ id: positiveId("ID") });
export const scanRunFileParamSchema = z.object({
  id: positiveId("ID"),
  fileId: positiveId("fileId"),
});

export const SCAN_RUN_NOT_FOUND = "スキャン記録が見つかりません";
export const SCAN_FILE_NOT_FOUND = "ファイルが見つかりません";
export const SCAN_RUN_ENDPOINT_NOT_FOUND = "対象エンドポイントが見つかりません";
export const SCAN_RUN_FORBIDDEN = "作成者または管理者のみが削除できます";
export const SCAN_FILE_FORBIDDEN = "添付した人、記録の作成者、または管理者のみが削除できます";
