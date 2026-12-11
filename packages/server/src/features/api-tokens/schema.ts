import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const API_TOKEN_NOT_FOUND = "APIトークンが見つかりません";

export const apiTokenIdParamSchema = z.object({ id: positiveId("ID") });
