import { z } from "zod";
import { versionSchema } from "./fields";
import { positiveId } from "./list";

export const SCAN_RUN_ENDPOINTS_MAX = 500;
/** Workers のリクエスト本文の上限（Free / Pro は 100MB）より小さくする */
export const MAX_SCAN_FILE_SIZE = 90 * 1024 * 1024;
const SCAN_FILE_NAME_MAX = 255;

// biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字の拒否が目的
const SCAN_FILE_NAME_PATTERN = /^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]+$/;

/**
 * ファイル名。ダウンロード時の Content-Disposition に入れるため、制御文字とパス区切りを拒否する。
 * 保存の画面で拡張子を偽装できる書字方向の制御文字も拒否する
 */
export const scanFileNameSchema = z
  .string()
  .trim()
  .min(1, "ファイル名を指定してください")
  .max(SCAN_FILE_NAME_MAX, `ファイル名は${SCAN_FILE_NAME_MAX}文字以内にしてください`)
  .regex(SCAN_FILE_NAME_PATTERN, "ファイル名に使えない文字が含まれています");

/** 作成と更新で共通の入力。更新は version を加える */
export const scanRunInputSchema = z.object({
  tool: z
    .string()
    .trim()
    .min(1, "ツールを入力してください")
    .max(100, "ツールは100文字以内で入力してください"),
  command: z.string().max(10_000, "コマンドは10000文字以内で入力してください").default(""),
  note: z.string().max(100_000, "メモは100000文字以内で入力してください").default(""),
  // 一覧は文字列のまま並べるので、時差や秒の小数の有無を揃えた UTC で保存する
  executedAt: z.iso
    .datetime({ offset: true, message: "実行日時を入力してください" })
    .transform((value) => new Date(value).toISOString()),
  endpointIds: z
    .array(z.number().int().positive("endpointIdは正の整数である必要があります"))
    .max(SCAN_RUN_ENDPOINTS_MAX, `対象エンドポイントは${SCAN_RUN_ENDPOINTS_MAX}件まで登録できます`)
    .refine((ids) => new Set(ids).size === ids.length, "対象エンドポイントが重複しています")
    .default([]),
});

export type ScanRunInput = z.input<typeof scanRunInputSchema>;

export const updateScanRunSchema = scanRunInputSchema.extend({
  version: versionSchema,
});

export type UpdateScanRunInput = z.input<typeof updateScanRunSchema>;

export const scanRunFileSchema = z.object({
  id: z.number().int(),
  filename: z.string(),
  size: z.number().int(),
  contentType: z.string(),
  uploadedByUserId: z.number().int().nullable(),
  createdAt: z.string(),
});

export type ScanRunFile = z.infer<typeof scanRunFileSchema>;

/** 対象エンドポイント。label は選択肢と同じ表示名 */
export const scanRunEndpointSchema = z.object({
  id: z.number().int(),
  label: z.string(),
  deleted: z.boolean(),
});

export type ScanRunEndpoint = z.infer<typeof scanRunEndpointSchema>;

export const scanRunResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  tool: z.string(),
  command: z.string(),
  note: z.string(),
  executedAt: z.string(),
  createdBy: z.object({ id: z.number().int(), username: z.string() }).nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  endpoints: z.array(scanRunEndpointSchema),
  files: z.array(scanRunFileSchema),
});

export type ScanRunResponse = z.infer<typeof scanRunResponseSchema>;

export const listScanRunsQuerySchema = z.object({
  endpointId: positiveId("endpointId").optional(),
});
