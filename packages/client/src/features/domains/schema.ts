import {
  DOMAIN_LIMIT_MESSAGES,
  DOMAIN_LIMITS,
  isOrderedPeriod,
  nameField,
  PERIOD_ORDER_ERROR,
  urlField,
} from "@riskarm/shared";
import { z } from "zod";

export const domainFormSchema = z
  .object({
    name: nameField,
    description: z
      .string()
      .max(DOMAIN_LIMITS.description, DOMAIN_LIMIT_MESSAGES.description)
      .default(""),
    url: urlField.default(""),
    attributeIds: z.array(z.number()).default([]),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    surveyItems: z
      .array(
        z.object({
          value: z
            .string()
            .max(DOMAIN_LIMITS.surveyItemLength, DOMAIN_LIMIT_MESSAGES.surveyItemLength),
        }),
      )
      // 空の欄は送らないので、入力のある項目だけを数える
      .refine(
        (items) => items.filter((item) => item.value.trim()).length <= DOMAIN_LIMITS.surveyItems,
        DOMAIN_LIMIT_MESSAGES.surveyItems,
      )
      .default([{ value: "" }]),
  })
  .refine(isOrderedPeriod, { message: PERIOD_ORDER_ERROR, path: ["endDate"] });

export type DomainFormInput = z.input<typeof domainFormSchema>;
export type DomainFormData = z.output<typeof domainFormSchema>;
