import { positiveId, vulnerabilityListColumnsValues } from "@riskarm/shared";
import { z } from "zod";

// 応答の形は client と共有する（@riskarm/shared/dto）。ここには入力検証だけを置く。
export const domainReportParamSchema = z.object({ domainId: positiveId("domainId") });

export const findingReportParamSchema = z.object({ findingId: positiveId("findingId") });

/** 脆弱性リストの形式。指定が無いときと知らない値は標準にする（画面の URL と同じ扱い） */
export const vulnerabilityListQuerySchema = z.object({
  columns: z.enum(vulnerabilityListColumnsValues).catch("basic"),
});
