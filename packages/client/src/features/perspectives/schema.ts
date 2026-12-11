import { perspectiveInputFields, perspectiveTargetValues } from "@riskarm/shared";
import { z } from "zod";
import { referenceRowsSchema } from "../../shared/utils/reference-rows";

export const perspectiveFormSchema = z.object({
  title: perspectiveInputFields.title,
  category: perspectiveInputFields.category,
  description: perspectiveInputFields.description,
  procedure: perspectiveInputFields.procedure,
  remediation: perspectiveInputFields.remediation,
  references: referenceRowsSchema,
  /** 作成のときだけ選べる */
  target: z.enum(perspectiveTargetValues),
  appliesToMethods: z.array(z.string()),
  attributeIds: z.array(z.number()),
  /** 選択欄の値。空文字は未設定 */
  defaultTemplateId: z.string(),
  // 空欄は valueAsNumber で NaN になり、整数の入力を求める文言を出す
  sortOrder: perspectiveInputFields.sortOrder,
});

export type PerspectiveFormData = z.infer<typeof perspectiveFormSchema>;
