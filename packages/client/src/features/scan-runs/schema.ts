import { scanRunInputSchema } from "@riskarm/shared";
import { z } from "zod";

const pad = (value: number) => String(value).padStart(2, "0");

/** ISO 8601 を `<input type="datetime-local">` の値（ブラウザの地域の時刻）にする */
export function toDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `<input type="datetime-local">` の値を ISO 8601（UTC）にする */
export function fromDateTimeLocal(value: string): string {
  return new Date(value).toISOString();
}

/**
 * スキャン記録のフォーム。対象エンドポイントは useFieldArray の行で持ち、
 * 選択肢の値に合わせて文字列にする。
 */
export const scanRunFormSchema = z
  .object({
    tool: scanRunInputSchema.shape.tool,
    command: scanRunInputSchema.shape.command,
    note: scanRunInputSchema.shape.note,
    executedAt: z
      .string()
      .refine((value) => !Number.isNaN(new Date(value).getTime()), "実行日時を入力してください"),
    endpoints: z.array(z.object({ endpointId: z.string() })),
  })
  .superRefine(({ endpoints }, ctx) => {
    const seen = new Set<string>();
    endpoints.forEach(({ endpointId }, index) => {
      if (endpointId === "") return;
      if (seen.has(endpointId)) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", index, "endpointId"],
          message: "同じエンドポイントが選ばれています",
        });
      }
      seen.add(endpointId);
    });
  });

export type ScanRunFormInput = z.input<typeof scanRunFormSchema>;
export type ScanRunFormOutput = z.output<typeof scanRunFormSchema>;

/** 検証済みのフォームの値を送信内容にする。未選択の行は送らない */
export function toScanRunInput({
  endpoints,
  executedAt,
  ...rest
}: ScanRunFormOutput): z.output<typeof scanRunInputSchema> {
  return {
    ...rest,
    executedAt: fromDateTimeLocal(executedAt),
    endpointIds: endpoints
      .filter(({ endpointId }) => endpointId !== "")
      .map(({ endpointId }) => Number(endpointId)),
  };
}
