import { z } from "zod";
import {
  ATTACHMENT_KEY_SOURCE,
  ATTACHMENT_PATH_PREFIX,
  stripAttachmentSignatures,
} from "../attachments";
import { parseHexColor } from "../hex-color";
import { REPORT_CONFIG_LIMITS } from "./report-config";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const PLAIN_ATTACHMENT_URL = new RegExp(`^${ATTACHMENT_PATH_PREFIX}${ATTACHMENT_KEY_SOURCE}$`);

const headerColor = z
  .string()
  .regex(HEX_COLOR, "帯の色は #rrggbb または #rgb の 16 進で指定してください");
/** 入力の短い形や全角の値は #rrggbb にしてから検証する */
const headerColorInput = z
  .string()
  .transform((text) => parseHexColor(text) ?? text)
  .pipe(headerColor);
const PLACEMENT_MESSAGE = "ロゴを帯の中に置き直してください";
const percentOfBand = z
  .number(PLACEMENT_MESSAGE)
  .min(0, PLACEMENT_MESSAGE)
  .max(100, PLACEMENT_MESSAGE);

/**
 * 報告書の各ページのヘッダーの帯。ロゴの位置と高さは帯に対する割合（%）で、幅はロゴの縦横比で決まる。
 * 応答のロゴは署名付き URL
 */
export const reportHeaderSchema = z.object({
  reportHeaderLogo: z.string().nullable(),
  reportHeaderLogoX: percentOfBand,
  reportHeaderLogoY: percentOfBand,
  reportHeaderLogoHeight: percentOfBand.positive(PLACEMENT_MESSAGE),
  reportHeaderColorStart: headerColor,
  reportHeaderColorEnd: headerColor,
});

export type ReportHeader = z.infer<typeof reportHeaderSchema>;

/** ロゴの無い帯（紺のグラデーション）。DB の列の既定値にも使う */
export const DEFAULT_REPORT_HEADER = {
  reportHeaderLogo: null,
  reportHeaderLogoX: 3,
  reportHeaderLogoY: 20,
  reportHeaderLogoHeight: 60,
  reportHeaderColorStart: "#0D0F1C",
  reportHeaderColorEnd: "#293056",
} as const satisfies ReportHeader;

/** システム設定の入力。画面のフォームと API の検証で共用する */
export const updateSettingsSchema = reportHeaderSchema.extend({
  /** 設定の画面から送る URL には署名が付いているので、署名を外して素の添付 URL だけを受ける */
  reportHeaderLogo: z
    .string()
    .transform((url) => stripAttachmentSignatures(url) ?? "")
    .pipe(z.string().regex(PLAIN_ATTACHMENT_URL, "ロゴの画像をアップロードし直してください"))
    .nullable(),
  reportHeaderColorStart: headerColorInput,
  reportHeaderColorEnd: headerColorInput,
  reportTitle: z
    .string()
    .trim()
    .min(1, "報告書のタイトルを入力してください")
    .max(255, "報告書のタイトルは255文字以内で入力してください"),
  notFoundPrefix: z
    .string()
    .trim()
    .min(1, "未検出の脆弱性のタイトルの先頭につける文字を入力してください")
    .max(100, "未検出の脆弱性のタイトルの先頭につける文字は100文字以内で入力してください"),
  /** 表紙付きの報告書の作成者の既定値。空なら表紙に作成者を出さない */
  reportAuthor: z
    .string()
    .trim()
    .max(
      REPORT_CONFIG_LIMITS.author,
      `作成者は${REPORT_CONFIG_LIMITS.author}文字以内で入力してください`,
    ),
  // 空欄は valueAsNumber で NaN になる
  sessionTtlDays: z
    .number({
      error: (issue) =>
        issue.input === undefined || Number.isNaN(issue.input)
          ? "ログインの有効期間を入力してください"
          : "ログインの有効期間は整数で入力してください",
    })
    .int("ログインの有効期間は整数で入力してください")
    .min(1, "ログインの有効期間は1日以上で入力してください")
    .max(90, "ログインの有効期間は90日以下で入力してください"),
});

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export const settingsResponseSchema = updateSettingsSchema.extend({ id: z.number().int() });

export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
