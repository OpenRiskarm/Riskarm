import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const domainIdParamSchema = z.object({ id: positiveId("ID") });

export type DomainIdParam = z.infer<typeof domainIdParamSchema>;

export const deleteDomainResponseSchema = z.object({
  success: z.boolean(),
  id: z.number(),
});
export type DeleteDomainResponse = z.infer<typeof deleteDomainResponseSchema>;
