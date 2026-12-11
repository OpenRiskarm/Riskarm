import { positiveId } from "@riskarm/shared";
import { z } from "zod";

// 入力の本文と一覧のクエリは client・cli と共有する（@riskarm/shared/dto）。ここにはパスの検証だけを置く。
export const endpointIdParamSchema = z.object({ id: positiveId("ID") });

export const domainEndpointParamSchema = z.object({ domainId: positiveId("domainId") });
