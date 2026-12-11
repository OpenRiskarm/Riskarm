import { type FlowInput, type FlowResponse, flowInputSchema } from "@riskarm/shared";
import { z } from "zod";

/**
 * 遷移フローのフォーム。ステップの本文は再現手順と同じく value に持ち（StepListField）、
 * エンドポイントとロールは選択欄の値に合わせて文字列（未選択は空文字）にする
 */
export const flowFormSchema = z.object({
  name: flowInputSchema.shape.name,
  description: flowInputSchema.shape.description,
  steps: z.array(z.object({ value: z.string(), endpointId: z.string(), roleId: z.string() })),
});

export type FlowFormInput = z.input<typeof flowFormSchema>;
export type FlowFormOutput = z.output<typeof flowFormSchema>;

export const emptyFlowStep = { value: "", endpointId: "", roleId: "" };

/** 保存済みの遷移フロー（新規なら null）をフォームの値にする。ステップが無ければ空のステップを 1 つ置く */
export function toFlowFormValues(flow: FlowResponse | null): FlowFormInput {
  const steps = (flow?.steps ?? []).map((step) => ({
    value: step.content,
    endpointId: step.endpoint ? String(step.endpoint.id) : "",
    roleId: step.role ? String(step.role.id) : "",
  }));
  return {
    name: flow?.name ?? "",
    description: flow?.description ?? "",
    steps: steps.length > 0 ? steps : [emptyFlowStep],
  };
}

const toId = (value: string) => (value === "" ? null : Number(value));

/**
 * 検証済みのフォームの値を送信内容にする。本文の前後の空白を除き、本文もエンドポイントもロールも空のステップだけを除く。
 * メールの受信のように本文だけのステップや、エンドポイントだけを指定したステップは残す
 */
export function toFlowInput({ steps, ...rest }: FlowFormOutput): FlowInput {
  return {
    ...rest,
    steps: steps
      .map((step) => ({ ...step, value: step.value.trim() }))
      .filter((step) => step.value !== "" || step.endpointId !== "" || step.roleId !== "")
      .map((step) => ({
        content: step.value,
        endpointId: toId(step.endpointId),
        roleId: toId(step.roleId),
      })),
  };
}
