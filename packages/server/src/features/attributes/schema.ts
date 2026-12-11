import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const attributeIdParamSchema = z.object({ id: positiveId("ID") });
