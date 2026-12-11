import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const domainCredentialParamSchema = z.object({ domainId: positiveId("domainId") });
export const credentialIdParamSchema = z.object({ id: positiveId("ID") });
