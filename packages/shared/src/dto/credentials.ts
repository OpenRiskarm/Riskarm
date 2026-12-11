import { z } from "zod";
import { versionSchema } from "./fields";

export const CREDENTIAL_USERS_MAX = 100;

/** 診断に使うアカウント。検証用のアカウントなので、パスワードも平文で共有する */
export const credentialInputSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "ユーザー名を入力してください")
    .max(200, "ユーザー名は200文字以内で入力してください"),
  // 前後の空白もパスワードの一部なので trim しない
  password: z
    .string()
    .min(1, "パスワードを入力してください")
    .max(500, "パスワードは500文字以内で入力してください"),
  note: z.string().max(2000, "メモは2000文字以内で入力してください").default(""),
  /** 認可のロール。アカウントと同じドメインのもの（サーバで検証する） */
  roleId: z
    .number()
    .int()
    .positive("roleIdは正の整数である必要があります")
    .nullable()
    .default(null),
  /** このアカウントを使う Riskarm のユーザー */
  userIds: z
    .array(z.number().int().positive("userIdは正の整数である必要があります"))
    .max(CREDENTIAL_USERS_MAX, `使用者は${CREDENTIAL_USERS_MAX}人まで登録できます`)
    .refine((ids) => new Set(ids).size === ids.length, "使用者が重複しています")
    .default([]),
});

export type CredentialInput = z.input<typeof credentialInputSchema>;
/** version は同期 CLI だけが送る。送られたときだけ一致を確かめる */
export const updateCredentialSchema = credentialInputSchema.extend({
  version: versionSchema.optional(),
});

export const credentialResponseSchema = z.object({
  id: z.number().int(),
  domainId: z.number().int(),
  username: z.string(),
  password: z.string(),
  note: z.string(),
  role: z.object({ id: z.number().int(), name: z.string(), deleted: z.boolean() }).nullable(),
  users: z.array(z.object({ id: z.number().int(), username: z.string() })),
  updatedAt: z.string(),
});

export type CredentialResponse = z.infer<typeof credentialResponseSchema>;
