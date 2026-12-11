import { z } from "zod";
import { choiceFilterSchema, listQuerySchema, listResponseSchema, textFilterSchema } from "./list";

export const userResponseSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  isAdmin: z.boolean(),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

export const userListResponseSchema = listResponseSchema(userResponseSchema);
export type UserListResponse = z.infer<typeof userListResponseSchema>;

export const userSortKeys = ["username", "isAdmin", "id"] as const;

/** ログイン中のユーザー（`/api/auth/check` の応答） */
export type AuthUser = UserResponse;

export const listUsersQuerySchema = listQuerySchema(userSortKeys).extend({
  username: textFilterSchema,
  isAdmin: choiceFilterSchema(["true", "false"]),
});

export const usernameField = z
  .string()
  .trim()
  .min(1, "ユーザー名を入力してください")
  .max(50, "ユーザー名は50文字以内で入力してください");

export const NEW_PASSWORD_MIN_LENGTH = 8;

/** 新しく設定するパスワード。ログインと現在のパスワードの確認は、設定済みの値を拒否しないよう制限を緩くしている */
export const newPasswordField = z
  .string()
  .min(NEW_PASSWORD_MIN_LENGTH, `パスワードは${NEW_PASSWORD_MIN_LENGTH}文字以上で入力してください`)
  .max(100, "パスワードは100文字以内で入力してください");

export const createUserSchema = z.object({
  username: usernameField,
  password: newPasswordField,
  isAdmin: z.boolean().default(false),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const changePasswordSchema = z.object({
  /** 本人による変更では必須。管理者が他人をリセットする場合は省略可 */
  currentPassword: z.string().min(1).max(100).optional(),
  newPassword: newPasswordField,
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const updateUserRoleSchema = z.object({
  isAdmin: z.boolean("管理者にするかどうかを指定してください"),
});

export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>;
