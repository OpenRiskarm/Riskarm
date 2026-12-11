import { categoryField } from "@riskarm/shared";
import { z } from "zod";
import { findingContentFormFields } from "../../shared/components/finding-content/content-form";

export const templateFormSchema = z.object({
  ...findingContentFormFields,
  category: categoryField.default(""),
  attributeIds: z.array(z.number()).default([]),
});

export type TemplateFormInput = z.input<typeof templateFormSchema>;
export type TemplateFormData = z.output<typeof templateFormSchema>;
