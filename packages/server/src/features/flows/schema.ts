import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const domainFlowParamSchema = z.object({ domainId: positiveId("domainId") });
export const flowIdParamSchema = z.object({ id: positiveId("ID") });
