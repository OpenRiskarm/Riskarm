import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Hono } from "hono";
import { sign } from "hono/jwt";
import { vi } from "vitest";
import { type AppEnv, createApp } from "../app";
import type * as schema from "../db/schema";
import { apiTokens } from "../db/schema";
import type { PdfRenderer } from "../features/reports/pdf-renderer";
import { generateApiToken, hashApiToken } from "../lib/crypto";
import type { NotificationEvent, NotificationPort } from "../shared/notifications";
import type { StoragePort } from "../shared/storage/port";
import { createTestDb, type TestDatabase, type TestSqlite } from "./test-db";

export const TEST_JWT_SECRET = "test-jwt-secret-key-12345678901234";
export const TEST_ATTACHMENT_SIGNING_KEY = "test-attachment-signing-key-12345678";

export function asD1Database(db: TestDatabase): DrizzleD1Database<typeof schema> {
  return db as unknown as DrizzleD1Database<typeof schema>;
}

export function createTestEnv(): AppEnv["Bindings"] {
  return {
    DB: {} as unknown as D1Database,
    BUCKET: {} as unknown as R2Bucket,
    JWT_SECRET: TEST_JWT_SECRET,
    ATTACHMENT_SIGNING_KEY: TEST_ATTACHMENT_SIGNING_KEY,
  };
}

/** 送出されたイベントを記録するフェイク通知ポート */
export type MockNotifications = NotificationPort & {
  publish: ReturnType<typeof vi.fn>;
  events: NotificationEvent[];
};

export function createMockNotifications(): MockNotifications {
  const events: NotificationEvent[] = [];
  const publish = vi.fn(async (event: NotificationEvent) => {
    events.push(event);
  });
  return { publish, events };
}

export type TestAppOptions = {
  /** パス → ルーター */
  routes: Record<string, Hono<AppEnv>>;
  notifications?: NotificationPort;
  storage?: StoragePort;
  pdfRenderer?: PdfRenderer;
  /** バインディングの上書き。未設定シークレットを再現する場合に使う */
  env?: Partial<AppEnv["Bindings"]>;
};

/**
 * 本番と同じ createApp() の配線を通したうえで、
 * db / storage / notifications / pdfRenderer だけをテスト実装へ差し替えたアプリを組み立てる。
 */
export function createTestApp(options: TestAppOptions): {
  app: Hono<AppEnv>;
  db: TestDatabase;
  sqlite: TestSqlite;
  notifications: MockNotifications | NotificationPort;
} {
  const { db, sqlite } = createTestDb();
  const notifications = options.notifications ?? createMockNotifications();

  const app = createApp({
    db: asD1Database(db),
    storage: options.storage,
    notifications,
    pdfRenderer: options.pdfRenderer,
  });

  const env = { ...createTestEnv(), ...options.env };
  app.use("/*", async (c, next) => {
    c.env = env;
    await next();
  });

  for (const [path, router] of Object.entries(options.routes)) {
    app.route(path, router);
  }

  return { app, db, sqlite, notifications };
}

export type TestUser = { id: number; username: string; isAdmin: boolean };

export async function getToken(user: TestUser): Promise<string> {
  return sign(
    {
      id: user.id,
      username: user.username,
      isAdmin: user.isAdmin,
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
    TEST_JWT_SECRET,
    "HS256",
  );
}

export async function getAuthHeader(user: TestUser): Promise<string> {
  return `Bearer ${await getToken(user)}`;
}

/** 個人用 API トークンを直接登録し、平文を返す */
export async function createTestApiToken(
  db: TestDatabase,
  userId: number,
  options: { name?: string; expiresAt?: string; admin?: boolean; readOnly?: boolean } = {},
): Promise<string> {
  const token = generateApiToken();
  await db.insert(apiTokens).values({
    userId,
    admin: options.admin ?? false,
    readOnly: options.readOnly ?? false,
    name: options.name ?? "test",
    tokenHash: await hashApiToken(token),
    expiresAt: options.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString(),
  });
  return token;
}

/** res.json() の unknown をテストから参照しやすくする */
// biome-ignore lint/suspicious/noExplicitAny: テストでレスポンス本文へ自由にアクセスするための意図的な緩和
export async function readJson<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T;
}
