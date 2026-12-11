import { zValidator as baseZValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

/** zValidator が middleware に付ける印。ルート一覧がルートごとの入力スキーマを読むために使う */
export type ValidatorInput = { target: keyof ValidationTargets; schema: ZodType };

/**
 * 検証失敗を他の API と同じ `{ error: string }` で返す zValidator。
 * 既定の失敗応答は ZodError をそのまま JSON にするため、画面にオブジェクトの塊が出てしまう。
 */
export const zValidator = <T extends ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) => {
  const middleware = baseZValidator(target, schema, (result, c) => {
    if (!result.success) {
      const [first] = result.error.issues;
      return c.json(
        { error: first?.message ?? "入力が不正です", issues: result.error.issues },
        400,
      );
    }
  });
  const input: ValidatorInput = { target, schema };
  return Object.assign(middleware, { input });
};
