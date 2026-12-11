import { positiveId } from "@riskarm/shared";
import { z } from "zod";

export const ROLE_NOT_FOUND = "ロールが見つかりません";
export const DUPLICATE_ROLE = "同じ名前のロールが存在します";

export const roleIdParamSchema = z.object({ id: positiveId("ID") });
export const endpointIdParamSchema = z.object({ id: positiveId("ID") });
export const domainAuthzParamSchema = z.object({ domainId: positiveId("domainId") });
