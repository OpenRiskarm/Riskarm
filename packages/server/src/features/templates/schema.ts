import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const TEMPLATE_NOT_FOUND = "テンプレートが見つかりません";

export const templateIdParamSchema = z.object({ id: positiveId("ID") });
