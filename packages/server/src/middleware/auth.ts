import {
  ADMIN_REQUIRED,
  API_TOKEN_PREFIX,
  READ_ONLY_TOKEN,
  SESSION_REQUIRED,
} from "@riskarm/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { verify } from "hono/jwt";
import type { AppEnv, SafeUser } from "../app";
import { apiTokens, users } from "../db/schema";
import { hashApiToken } from "../lib/crypto";
import { CONFIG_ERROR, requireSecret } from "../lib/env";

export type JWTPayload = {
  id: number;
  username: string;
  isAdmin: boolean;
  exp: number;
};

export type AuthMethod = "session" | "token";

/**
 * Bearer トークンを検証し、D1 から最新のユーザー情報を読んで passwordHash を除いた形で c.set("user") に設定する。
 * rk_ で始まるものは個人用 API トークン、それ以外はセッションの JWT として扱う。
 */
export const authRequired = createMiddleware<AppEnv>(async (c, next) => {
  // セッションJWTはヘッダーからだけ受け取る。クエリ文字列はアクセスログ・Referer・履歴に残るため受理しない。
  // <img> から取得する添付画像は shared/attachment-signing.ts の署名付きURLを使う。
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : undefined;

  if (!token) {
    return c.json({ error: "ログインしてください" }, 401);
  }

  const method: AuthMethod = token.startsWith(API_TOKEN_PREFIX) ? "token" : "session";
  const result =
    method === "token" ? await resolveApiTokenUser(c, token) : await resolveSessionUser(c, token);
  if (result instanceof Response) {
    return result;
  }

  c.set("user", result);
  c.set("authMethod", method);
  await next();
});

async function resolveSessionUser(c: Context<AppEnv>, token: string): Promise<SafeUser | Response> {
  let secret: string;
  try {
    secret = requireSecret(c.env, "JWT_SECRET");
  } catch (err) {
    // 設定ミスを握りつぶさず、どの変数が欠けているかをログに残す
    console.error("[auth] 設定エラー:", err instanceof Error ? err.message : err);
    return c.json({ error: CONFIG_ERROR.jwtSecret }, 500);
  }

  let payload: JWTPayload;
  try {
    payload = (await verify(token, secret, "HS256")) as JWTPayload;
  } catch {
    return c.json({ error: "ログインの有効期限が切れたか、認証情報が正しくありません" }, 401);
  }

  const db = c.get("db");
  if (!db) {
    console.error("[auth] 設定エラー: D1 バインディング DB が利用できません");
    return c.json({ error: CONFIG_ERROR.database }, 500);
  }

  const [user] = await db.select().from(users).where(eq(users.id, payload.id)).limit(1);

  if (!user) {
    return c.json({ error: "ユーザーが存在しません" }, 401);
  }

  return { id: user.id, username: user.username, isAdmin: user.isAdmin };
}

/**
 * 管理者として扱うのは、admin を付けて作ったトークンで、所有者が今も管理者のときだけ。
 * トークンが漏れたときに、ユーザーの追加や他人のパスワードの変更、通知先の登録まで許さないよう、
 * それらの route には sessionRequired を付ける。
 * 読み取り専用のトークンは GET と HEAD だけを通す。
 */
async function resolveApiTokenUser(
  c: Context<AppEnv>,
  token: string,
): Promise<SafeUser | Response> {
  const db = c.get("db");
  if (!db) {
    console.error("[auth] 設定エラー: D1 バインディング DB が利用できません");
    return c.json({ error: CONFIG_ERROR.database }, 500);
  }

  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      isAdmin: sql<number>`${apiTokens.admin} AND ${users.isAdmin}`.mapWith(Boolean),
      readOnly: apiTokens.readOnly,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, await hashApiToken(token)),
        gt(apiTokens.expiresAt, new Date().toISOString()),
      ),
    )
    .limit(1);

  if (!row) {
    return c.json({ error: "APIトークンが無効か、有効期限が切れています" }, 401);
  }

  const { readOnly, ...user } = row;
  if (readOnly && c.req.method !== "GET" && c.req.method !== "HEAD") {
    return c.json(READ_ONLY_TOKEN, 403);
  }

  return user;
}

/**
 * ブラウザのセッションを要求する。authRequired の後に使う。
 * トークンの管理、パスワードの変更、ユーザーの管理、設定に付け、漏れたトークンからアカウントを乗っ取らせない。
 * ログアウトにも付ける（トークンは有効なまま残るので、ログアウトの通知を送らせない）。
 * reports/report-pdf.ts が描画用に発行する短期の JWT は session として通り、
 * 読み取り専用の APIトークンから発行したものも制限を受けないため、JWT を呼び出し元に返すエンドポイントは作らない。
 */
export const sessionRequired = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("authMethod") !== "session") {
    return c.json(SESSION_REQUIRED, 403);
  }
  await next();
});

/** authRequired を通った後のユーザー。authRequired を付けていない route で呼ぶのは実装の誤りなので例外にする */
export function authenticatedUser(c: Context<AppEnv>): SafeUser {
  const user = c.get("user");
  if (!user) {
    throw new Error("authRequired を通っていない route で authenticatedUser を呼び出しました");
  }
  return user;
}

/**
 * 管理者権限を要求する。authRequired の後に使う。
 */
export const adminRequired = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user) {
    return c.json({ error: "ログインしてください" }, 401);
  }

  if (!user.isAdmin) {
    return c.json(ADMIN_REQUIRED, 403);
  }

  await next();
});

/**
 * 削除済みの行を返す一覧を管理者に限る。authRequired とクエリの検証の後に使う。
 *
 * @param subject エラー文の対象。「削除済みの{subject}は管理者だけが閲覧できます」になる
 * @param value 削除済みを求める deleted の値。エンドポイントの一覧は削除済みを含める "include" を使う
 * @example
 * factory.createHandlers(zValidator("query", schema), deletedListAdminOnly("ドメイン"), handler)
 */
export const deletedListAdminOnly = (subject: string, value: "only" | "include" = "only") =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (c.req.query("deleted") === value && !c.get("user")?.isAdmin) {
      return c.json({ error: `削除済みの${subject}は管理者だけが閲覧できます` }, 403);
    }
    await next();
  });
