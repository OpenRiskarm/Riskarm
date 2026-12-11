import { userResponseSchema } from "@riskarm/shared";
import { z } from "zod";

export const loginBodySchema = z.object({
  username: z
    .string()
    .min(1, "ユーザー名を入力してください")
    .max(100, "ユーザー名は100文字以内で入力してください"),
  password: z
    .string()
    .min(1, "パスワードを入力してください")
    .max(128, "パスワードは128文字以内で入力してください"),
});

export type LoginBody = z.infer<typeof loginBodySchema>;

export const loginResponseSchema = z.object({
  token: z.string(),
  user: userResponseSchema,
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;
