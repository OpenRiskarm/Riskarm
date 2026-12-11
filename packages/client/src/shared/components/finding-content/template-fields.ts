import type { FindingResponse } from "@riskarm/shared";
import { toReferenceRows } from "../../utils/reference-rows";
import type { FindingContentFormInput } from "./content-form";

export type TemplateFields = FindingContentFormInput;

/**
 * テンプレート（または Finding）の内容をフォームの値にする。発生箇所はドメインごとなので含めない。
 * テンプレートのフォームも同じ値を使う
 */
export function templateToFormValues(
  template: Pick<FindingResponse, keyof TemplateFields>,
): TemplateFields {
  return {
    title: template.title,
    notFound: template.notFound,
    severity: template.severity,
    feasibility: template.feasibility,
    severityReason: template.severityReason,
    feasibilityReason: template.feasibilityReason,
    description: template.description,
    reproductionSteps:
      template.reproductionSteps.length > 0
        ? template.reproductionSteps.map((value) => ({ value }))
        : [{ value: "" }],
    solutions: template.solutions,
    otherRemarks: template.otherRemarks,
    references: toReferenceRows(template.references),
  };
}

/** 未入力の新規作成のフォームの値。評価はこの値のままなら未入力とみなす */
export const BLANK_TEMPLATE_FIELDS: TemplateFields = {
  title: "",
  notFound: false,
  severity: "その他",
  feasibility: "不可",
  severityReason: "",
  feasibilityReason: "",
  description: "",
  reproductionSteps: [{ value: "" }],
  solutions: "",
  otherRemarks: "",
  references: [],
};

const trimmed = (value: string | undefined) => (value ?? "").trim();

/** テンプレートで置き換わる欄の名前と、比べるための値（前後の空白と空の行を除く） */
const REPLACEABLE_FIELDS: [string, (values: TemplateFields) => unknown][] = [
  ["タイトル", (v) => trimmed(v.title)],
  ["未検出", (v) => v.notFound ?? false],
  ["被害度", (v) => v.severity],
  ["実現度", (v) => v.feasibility],
  ["被害度の理由", (v) => trimmed(v.severityReason)],
  ["実現度の理由", (v) => trimmed(v.feasibilityReason)],
  ["説明", (v) => trimmed(v.description)],
  ["再現手順", (v) => (v.reproductionSteps ?? []).map((s) => trimmed(s.value)).filter(Boolean)],
  ["対策方法", (v) => trimmed(v.solutions)],
  ["補足", (v) => trimmed(v.otherRemarks)],
  [
    "参考文献",
    (v) =>
      (v.references ?? [])
        .map((r) => [trimmed(r.title), trimmed(r.url), trimmed(r.publisher)])
        .filter((r) => r.some(Boolean)),
  ],
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface InsertedField {
  label: string;
  /** 入力済みの値をテンプレートの値（空を含む）で置き換える */
  overwrites: boolean;
}

/**
 * テンプレートを挿入すると値が入る欄と、入力済みの値を置き換える欄。
 * テンプレートの値が空で、フォームも未入力の欄は変わらないので挙げない
 *
 * @example
 * templateInsertedFields(currentValues, templateToFormValues(template))
 * // => [{ label: "タイトル", overwrites: true }, { label: "説明", overwrites: false }]
 */
export function templateInsertedFields(
  current: TemplateFields,
  next: TemplateFields,
): InsertedField[] {
  return REPLACEABLE_FIELDS.flatMap(([label, value]) => {
    const blank = value(BLANK_TEMPLATE_FIELDS);
    const overwrites = !same(value(current), blank) && !same(value(current), value(next));
    return overwrites || !same(value(next), blank) ? [{ label, overwrites }] : [];
  });
}

/**
 * テンプレートを挿入すると失われる入力の欄の名前。入力済み（未入力の値と異なる）で、
 * テンプレートの値と異なる欄を挙げる。テンプレートで空になる欄も含める
 */
export function templateReplacedFields(current: TemplateFields, next: TemplateFields): string[] {
  return templateInsertedFields(current, next)
    .filter((field) => field.overwrites)
    .map((field) => field.label);
}
