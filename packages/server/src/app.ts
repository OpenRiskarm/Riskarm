import { INTERNAL_SERVER_ERROR } from "@riskarm/shared";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { User } from "./db/schema";
import * as schema from "./db/schema";
import { BrowserPdfRenderer, type PdfRenderer } from "./features/reports/pdf-renderer";
import { signAttachmentUrlsInResponse } from "./middleware/attachment-urls";
import type { AuthMethod } from "./middleware/auth";
import { createNotificationDispatcher, type NotificationPort } from "./shared/notifications";
import { R2StorageAdapter } from "./shared/storage/adapter";
import type { StoragePort } from "./shared/storage/port";

// 検証の失敗は画面にそのまま表示するので、zod の既定の文面を日本語にする
z.config(z.locales.ja());

/** Hono 自身が投げる HTTPException の文面を日本語にする。ここに無い文面はそのまま返す */
const HONO_MESSAGES_JA: Record<string, string> = {
  "Malformed JSON in request body": "リクエストの本文を JSON として読み取れません",
};

export type SafeUser = Omit<User, "passwordHash">;

export type AppEnv = {
  Bindings: {
    DB: D1Database;
    BUCKET: R2Bucket;
    JWT_SECRET: string;
    ATTACHMENT_SIGNING_KEY: string;
    /** 通知に埋め込むリンクの起点。未設定ならリンクを張らない（wrangler.toml の [vars]） */
    APP_BASE_URL?: string;
    ASSETS?: Fetcher;
    /** Browser Rendering。ローカルは wrangler dev が Chromium で動かす。無ければサーバーPDFは 503 になる */
    BROWSER?: Fetcher;
  };
  Variables: {
    db: DrizzleD1Database<typeof schema>;
    user?: SafeUser;
    authMethod?: AuthMethod;
    storage?: StoragePort;
    notifications?: NotificationPort;
    pdfRenderer?: PdfRenderer;
  };
};

/**
 * バインディングの代わりにテスト用の実装を注入する。本番では未指定で、c.env のバインディングから解決する。
 */
export type AppDependencyOverrides = {
  db?: DrizzleD1Database<typeof schema>;
  storage?: StoragePort;
  notifications?: NotificationPort;
  pdfRenderer?: PdfRenderer;
};

/**
 * 通知リンクとサーバーPDFの描画先の起点。Host ヘッダは攻撃者が指定できるため使わない
 * （正規に見えるフィッシングリンクの通知や、PDF 描画用トークンの任意ホストへの送信を許してしまう）。
 * 未設定時は空文字を返す（通知はリンクなしの文面、PDF は 503）。
 */
export function resolveAppBaseUrl(env: AppEnv["Bindings"] | undefined): string {
  const configured = env?.APP_BASE_URL?.trim();
  if (!configured) {
    return "";
  }

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    console.error(`[config] APP_BASE_URL が URL として不正です: ${configured}`);
    return "";
  }

  // http(s) 以外は origin が文字列 "null" になり、リンクが null/... になる
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    console.error(`[config] APP_BASE_URL は http(s) である必要があります: ${configured}`);
    return "";
  }

  // サブパス配信（リバースプロキシ配下の /riskarm など）のパスを保つ
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

export function createApp(overrides: AppDependencyOverrides = {}) {
  const app = new Hono<AppEnv>();

  // 静的アセットは Worker を通らないので、packages/client/public/_headers でも同じ値を付ける
  app.use("/*", async (c, next) => {
    await next();
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
  });

  app.use("/*", async (c, next) => {
    if (overrides.db) {
      c.set("db", overrides.db);
    } else if (!c.get("db") && c.env?.DB) {
      c.set("db", drizzle(c.env.DB, { schema }));
    }

    if (overrides.storage) {
      c.set("storage", overrides.storage);
    } else if (!c.get("storage") && c.env?.BUCKET) {
      c.set("storage", new R2StorageAdapter(c.env.BUCKET));
    }

    if (overrides.notifications) {
      c.set("notifications", overrides.notifications);
    } else if (!c.get("notifications") && c.get("db")) {
      c.set("notifications", createNotificationDispatcher(c.get("db"), resolveAppBaseUrl(c.env)));
    }

    if (overrides.pdfRenderer) {
      c.set("pdfRenderer", overrides.pdfRenderer);
    } else if (!c.get("pdfRenderer") && c.env?.BROWSER) {
      c.set("pdfRenderer", new BrowserPdfRenderer(c.env.BROWSER));
    }

    await next();
  });

  app.use("/api/*", signAttachmentUrlsInResponse);

  // 画面は { error } を前提にしている。Hono 既定のプレーンテキスト応答にしない
  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      if (err.res) return err.getResponse();
      return c.json({ error: HONO_MESSAGES_JA[err.message] ?? err.message }, err.status);
    }
    console.error(err);
    return c.json({ error: INTERNAL_SERVER_ERROR }, 500);
  });

  return app;
}
