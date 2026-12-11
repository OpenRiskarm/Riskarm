import { findingContentCreateFields } from "@riskarm/shared";
import { z } from "zod";
import { fromReferenceRows, referenceRowsSchema } from "../../utils/reference-rows";

/** Finding とテンプレートのフォームに共通する本文の項目。手順・参考文献は入力欄の行の形で持つ */
export const findingContentFormFields = {
  ...findingContentCreateFields,
  reproductionSteps: z.array(z.object({ value: z.string() })).default([{ value: "" }]),
  references: referenceRowsSchema.default([]),
};

const findingContentFormSchema = z.object(findingContentFormFields);

export type FindingContentFormInput = z.input<typeof findingContentFormSchema>;
export type FindingContentFormData = z.output<typeof findingContentFormSchema>;

/**
 * フォームの本文の値を API の入力にする。手順は前後の空白と空の手順を除き、すべて空なら server の既定値と同じ [""] を送る。
 * 未検出でも評価・理由・対策方法は送る。空に置き換えると、未検出を解除して戻したときに入力済みの内容が失われる
 */
export function formValuesToParams(data: FindingContentFormData) {
  const steps = data.reproductionSteps.map((step) => step.value.trim()).filter(Boolean);
  return {
    title: data.title,
    notFound: data.notFound,
    severity: data.severity,
    feasibility: data.feasibility,
    severityReason: data.severityReason,
    feasibilityReason: data.feasibilityReason,
    description: data.description,
    reproductionSteps: steps.length > 0 ? steps : [""],
    solutions: data.solutions,
    otherRemarks: data.otherRemarks,
    references: fromReferenceRows(data.references),
  };
}

/** Finding とテンプレートの作成・更新に共通する本文の入力 */
export type FindingContentParams = ReturnType<typeof formValuesToParams>;
