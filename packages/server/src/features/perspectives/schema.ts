import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const DEFAULT_TEMPLATE_NOT_FOUND = "既定のテンプレートが見つかりません";

export const perspectiveIdParamSchema = z.object({ id: positiveId("ID") });
