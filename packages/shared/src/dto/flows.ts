import { z } from "zod";
import { endpointSummarySchema } from "./endpoints";
import { versionSchema } from "./fields";

export const FLOW_NOT_FOUND = "遷移フローが見つかりません";
export const FLOW_STEPS_MAX = 100;
const FLOW_MARKDOWN_MAX = 20_000;

/** ステップの入力。エンドポイントとロールは遷移フローと同じドメインのもの（サーバで検証する） */
export const flowStepInputSchema = z.object({
  content: z
    .string()
    .max(FLOW_MARKDOWN_MAX, `ステップは${FLOW_MARKDOWN_MAX}文字以内で入力してください`)
    .default(""),
  /** メールの受信のようにリクエストの無いステップは null */
  endpointId: z
    .number()
    .int()
    .positive("endpointIdは正の整数である必要があります")
    .nullable()
    .default(null),
  roleId: z
    .number()
    .int()
    .positive("roleIdは正の整数である必要があります")
    .nullable()
    .default(null),
});

export type FlowStepInput = z.input<typeof flowStepInputSchema>;

/** 作成の入力。ステップは並び順に送る */
export const flowInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "名前を入力してください")
    .max(255, "名前は255文字以内で入力してください"),
  description: z
    .string()
    .max(FLOW_MARKDOWN_MAX, `説明は${FLOW_MARKDOWN_MAX}文字以内で入力してください`)
    .default(""),
  steps: z
    .array(flowStepInputSchema)
    .max(FLOW_STEPS_MAX, `ステップは${FLOW_STEPS_MAX}件まで登録できます`)
    // 画面のフォームと同じく、何も入っていないステップは保存しない（API から直接送られた場合）
    .transform((steps) =>
      steps.filter(
        (step) => step.content.trim() !== "" || step.endpointId !== null || step.roleId !== null,
      ),
    )
    .default([]),
});

export type FlowInput = z.input<typeof flowInputSchema>;

/** 更新はステップを含めて全体を置き換える */
export const updateFlowSchema = flowInputSchema.extend({ version: versionSchema });

export type UpdateFlowInput = z.input<typeof updateFlowSchema>;

/** ステップの応答。origin が空のエンドポイントは、ドメインの URL のオリジンで補ってある */
export const flowStepSchema = z.object({
  content: z.string(),
  endpoint: endpointSummarySchema.extend({ deleted: z.boolean() }).nullable(),
  role: z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() }).nullable(),
});

export type FlowStep = z.infer<typeof flowStepSchema>;

export const flowResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  name: z.string(),
  description: z.string(),
  version: z.number().int(),
  deleted: z.boolean(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  steps: z.array(flowStepSchema),
});

export type FlowResponse = z.infer<typeof flowResponseSchema>;

/** 一覧の行。説明とステップは含めない */
export const flowListItemSchema = flowResponseSchema.omit({ description: true, steps: true });

export type FlowListItem = z.infer<typeof flowListItemSchema>;

export const listFlowsQuerySchema = z.object({
  /** 管理者だけが指定できる。削除済みの行も有効な行と合わせて返す */
  deleted: z.enum(["include"]).optional(),
});
