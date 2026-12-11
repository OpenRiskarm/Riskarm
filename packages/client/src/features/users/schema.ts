import { NEW_PASSWORD_MIN_LENGTH, newPasswordField } from "@riskarm/shared";
import { z } from "zod";

/** 新しいパスワードの欄の説明。ユーザーの追加とパスワードの変更で同じ条件を示す */
export const NEW_PASSWORD_DESCRIPTION = `${NEW_PASSWORD_MIN_LENGTH}文字以上`;

export const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "現在のパスワードを入力してください"),
    newPassword: newPasswordField,
    confirmPassword: z.string().min(1, "確認用パスワードを入力してください"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "新しいパスワードが一致しません",
    path: ["confirmPassword"],
  });

export type ChangePasswordFormInput = z.input<typeof changePasswordFormSchema>;
export type ChangePasswordFormData = z.output<typeof changePasswordFormSchema>;
