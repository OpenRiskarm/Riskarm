import { z } from "zod";
import { isValidCalendarDate, todayInTokyo } from "../date";
import { isHttpUrl, normalizeHttpUrl } from "../url";
import { attributeIdsSchema } from "./attributes";
import { versionSchema } from "./fields";
import {
  deletedFilterSchema,
  listQuerySchema,
  listResponseSchema,
  selectOptionSchema,
  textFilterSchema,
} from "./list";

export const domainResponseSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string(),
  url: z.string(),
  /** 診断期間は日付のみ (YYYY-MM-DD) */
  startDate: z.string(),
  endDate: z.string(),
  surveyItems: z.array(z.string()),
  attributeIds: z.array(z.number().int()),
  createdAt: z.string(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
});

export type DomainResponse = z.infer<typeof domainResponseSchema>;

/** 一覧には診断実施項目を含めない */
export const domainListItemSchema = domainResponseSchema.omit({ surveyItems: true });
export type DomainListItem = z.infer<typeof domainListItemSchema>;

export const domainListResponseSchema = listResponseSchema(domainListItemSchema);
export type DomainListResponse = z.infer<typeof domainListResponseSchema>;

export const domainSortKeys = ["createdAt", "id", "name", "url", "startDate", "deletedAt"] as const;

const DATE_REGEX = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** 日付部分の実在に加え、ISO 日時として与えられた場合は時刻部分も妥当であること */
function isValidDateInput(val: string): boolean {
  return isValidCalendarDate(val) && !Number.isNaN(Date.parse(val));
}

const dateField = z.preprocess(
  (val) => {
    if (val === "" || val === null || val === undefined) {
      return undefined;
    }
    return String(val);
  },
  z
    .string()
    .regex(DATE_REGEX, "日付は YYYY-MM-DD の形式で入力してください")
    .refine(isValidDateInput, { message: "存在しない日付です" })
    // 診断期間は「日」の粒度しか意味を持たない。保存形式を YYYY-MM-DD に
    // 揃えておくと、インポートと単体作成で同じ値になり、文字列比較もできる。
    .transform((val) => val.slice(0, 10))
    .optional(),
);

/** 期間の逆転を防ぐ。両方が指定されたときだけ検証する */
export function isOrderedPeriod(data: { startDate?: string; endDate?: string }): boolean {
  if (!data.startDate || !data.endDate) return true;
  return data.startDate <= data.endDate;
}

export const PERIOD_ORDER_ERROR = "開始日は終了日以前である必要があります";

const PERIOD_ERROR = { message: PERIOD_ORDER_ERROR, path: ["endDate"] };

/** ドメインの入力の上限。画面のフォームと API の検証で共用する */
export const DOMAIN_LIMITS = {
  name: 255,
  description: 10_000,
  url: 2048,
  surveyItems: 50,
  surveyItemLength: 200,
} as const;

/** 項目ごとの上限を超えたときの文言（フォームと API で同じにする） */
export const DOMAIN_LIMIT_MESSAGES = {
  name: `ドメイン名は${DOMAIN_LIMITS.name}文字以内で入力してください`,
  url: `URL は${DOMAIN_LIMITS.url}文字以内で入力してください`,
  description: `説明は${DOMAIN_LIMITS.description}文字以内で入力してください`,
  surveyItems: `診断実施項目は${DOMAIN_LIMITS.surveyItems}項目以内で入力してください`,
  surveyItemLength: `診断実施項目は1項目${DOMAIN_LIMITS.surveyItemLength}文字以内で入力してください`,
} as const;

export const nameField = z
  .string()
  .trim()
  .min(1, "ドメイン名を入力してください")
  .max(DOMAIN_LIMITS.name, DOMAIN_LIMIT_MESSAGES.name);

// 画面からの単体登録はスキーム省略を補完しない（その場で直せるため）
export const urlField = z
  .string()
  .trim()
  .max(DOMAIN_LIMITS.url, DOMAIN_LIMIT_MESSAGES.url)
  .refine(
    (val) => val === "" || isHttpUrl(val),
    "URL は http:// または https:// で入力してください",
  );

/**
 * インポートの URL。スキームの無い値（`example.com`）は https:// を補い、WHATWG の正規形にする。
 * 正規形を再び通しても同じ値になるので、client で検証した行を server で検証し直しても変わらない。
 */
const importUrlField = z
  .string()
  .trim()
  .max(DOMAIN_LIMITS.url, DOMAIN_LIMIT_MESSAGES.url)
  .transform((val, ctx) => {
    if (val === "") return "";
    const normalized = normalizeHttpUrl(val);
    if (normalized === null) {
      ctx.addIssue({
        code: "custom",
        message: "URL は http:// または https:// で入力してください",
      });
      return z.NEVER;
    }
    return normalized;
  });

const descriptionField = z
  .string()
  .max(DOMAIN_LIMITS.description, DOMAIN_LIMIT_MESSAGES.description);

const surveyItemsField = z
  .array(z.string().max(DOMAIN_LIMITS.surveyItemLength, DOMAIN_LIMIT_MESSAGES.surveyItemLength))
  .max(DOMAIN_LIMITS.surveyItems, DOMAIN_LIMIT_MESSAGES.surveyItems);

const domainInputFields = {
  name: nameField,
  description: descriptionField.default(""),
  startDate: dateField,
  endDate: dateField,
  surveyItems: surveyItemsField.default([]),
};

// 欠けた側を今日で埋めてから判定する。埋める前に判定すると片側だけ未来/過去の期間が逆転したまま入る
const fillPeriod = <T extends { startDate?: string; endDate?: string }>(data: T) => ({
  ...data,
  startDate: data.startDate ?? todayInTokyo(),
  endDate: data.endDate ?? todayInTokyo(),
});

// 属性はインポートの対象外なので domainInputFields に入れない
export const createDomainSchema = z
  .object({
    ...domainInputFields,
    url: urlField.default(""),
    attributeIds: attributeIdsSchema.default([]),
  })
  .transform(fillPeriod)
  .refine(isOrderedPeriod, PERIOD_ERROR);

export type CreateDomainInput = z.infer<typeof createDomainSchema>;

export const updateDomainSchema = z
  .object({
    name: nameField.optional(),
    description: descriptionField.optional(),
    url: urlField.optional(),
    startDate: dateField,
    endDate: dateField,
    surveyItems: surveyItemsField.optional(),
    attributeIds: attributeIdsSchema.optional(),
    // 送ると、取得した後に他の更新があったとき 409 になる。画面は送らない（後の保存が有効）
    version: versionSchema.optional(),
  })
  .refine(
    (data) => Object.entries(data).some(([key, val]) => key !== "version" && val !== undefined),
    { message: "更新する項目を1つ以上指定してください" },
  )
  // 片方だけの更新は既存値と突き合わせないと判定できないため、
  // 両方が同じリクエストに含まれるときだけ検証する（画面は常に両方を送る）。
  .refine(isOrderedPeriod, PERIOD_ERROR);

export type UpdateDomainInput = z.infer<typeof updateDomainSchema>;

export const domainImportRowSchema = z
  .object({ ...domainInputFields, url: importUrlField.default("") })
  .transform(fillPeriod)
  .refine(isOrderedPeriod, PERIOD_ERROR);

export type DomainImportRow = z.output<typeof domainImportRowSchema>;

export const MAX_DOMAIN_IMPORT_ROWS = 200;

export const bulkCreateDomainSchema = z.object({
  domains: z
    .array(domainImportRowSchema)
    .min(1, "登録するドメインがありません")
    .max(MAX_DOMAIN_IMPORT_ROWS, `一度に登録できるドメインは${MAX_DOMAIN_IMPORT_ROWS}件までです`),
});

export const bulkCreateDomainResponseSchema = z.object({ created: z.number().int() });
export type BulkCreateDomainResponse = z.infer<typeof bulkCreateDomainResponseSchema>;

/** 選択肢。インポートの重複判定にも使うので URL を含める */
export const domainOptionSchema = selectOptionSchema.extend({ url: z.string() });
export type DomainOption = z.infer<typeof domainOptionSchema>;

/**
 * インポートの重複判定のキー。同じ名前（大文字小文字を区別しない）か、同じ正規化 URL なら重複とする。
 * URL が空、または URL として読めないときは URL のキーを作らない。
 */
export function domainKeys(domain: { name: string; url: string }): string[] {
  const keys = [`name:${domain.name.trim().toLowerCase()}`];
  const url = domain.url.trim() && normalizeHttpUrl(domain.url.trim());
  if (url) keys.push(`url:${url}`);
  return keys;
}

export const domainListQuerySchema = listQuerySchema(domainSortKeys).extend({
  ...deletedFilterSchema.shape,
  name: textFilterSchema,
  description: textFilterSchema,
  url: textFilterSchema,
});
