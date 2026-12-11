import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { apiRoutes } from "@riskarm/server/src/routes";
import { MemoryStorageAdapter } from "@riskarm/server/src/shared/storage/adapter";
import {
  createTestApiToken,
  createTestApp,
  getAuthHeader,
} from "@riskarm/server/src/test/create-test-app";
import { seedUsers } from "@riskarm/server/src/test/seed";
import { onTestFinished } from "vitest";
import { RiskarmApi } from "../api";
import type { SyncContext } from "../sync/commands";
import { git } from "../sync/git";

export const BASE_URL = "https://riskarm.test";
export const FAKE_PDF = new TextEncoder().encode("%PDF-1.7 fake");

export const alice = { id: 1, username: "alice", isAdmin: false };
export const bob = { id: 2, username: "bob", isAdmin: false };
export const admin = { id: 3, username: "admin", isAdmin: true };

/**
 * 本番と同じルートとテスト DB を持つアプリ、API トークンの API クライアント、空の同期先のディレクトリを用意する。
 * 同期先は実際の git リポジトリになるので、取得した履歴を git のコマンドで確かめられる
 */
export async function setupSync({ tokenUser = alice, adminToken = false } = {}) {
  const { app, db } = createTestApp({
    routes: apiRoutes,
    storage: new MemoryStorageAdapter(),
    pdfRenderer: { render: async () => FAKE_PDF },
    env: { APP_BASE_URL: BASE_URL },
  });
  await seedUsers(db, [alice, bob, admin]);
  const token = await createTestApiToken(db, tokenUser.id, { admin: adminToken });
  /** 応答を返した直後に呼ぶ処理。取得の途中でサーバーに変更が入る場合を再現する */
  const afterResponse: ((path: string) => Promise<void>)[] = [];
  /** API クライアントが送った要求のパス（送った順） */
  const requested: string[] = [];
  /** API クライアントが送った要求のパスとクエリ（送った順） */
  const requestedUrls: string[] = [];
  /** 応答の本文を書き換えるパス。古いサーバーの応答を再現する */
  const rewrite = new Map<string, (body: Record<string, unknown>) => unknown>();
  /** 404 を返すパス。その API を持たない古いサーバーを再現する */
  const missing = new Set<string>();
  /** 要求に付ける limit。1 ページの上限を超える件数を、少ない行で再現する */
  const pageLimit = new Map<string, number>();
  let failSync = false;
  const api = new RiskarmApi(BASE_URL, token, async (input, init) => {
    const url = new URL((input as Request).url);
    const { pathname, search } = url;
    const limit = pageLimit.get(pathname);
    if (limit !== undefined) url.searchParams.set("limit", String(limit));
    if (failSync && pathname.startsWith("/api/sync/")) {
      failSync = false;
      throw new TypeError("fetch failed", { cause: new Error("接続が切れました") });
    }
    requested.push(pathname);
    requestedUrls.push(pathname + search);
    if (missing.has(pathname)) return Response.json({ error: "Not Found" }, { status: 404 });
    const res = await app.request(
      limit === undefined ? (input as Request) : new Request(url, input as Request),
      init,
    );
    for (const hook of afterResponse) await hook(pathname);
    const edit = rewrite.get(pathname);
    return edit ? Response.json(edit(await res.json()), { status: res.status }) : res;
  });
  const dir = await mkdtemp(join(tmpdir(), "riskarm-sync-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));

  const lines: string[] = [];
  const context: SyncContext = { api, dir, log: (line) => lines.push(line) };

  /** 画面からの操作にあたる要求を、ユーザーのセッションで送る */
  const send = async (user: typeof alice, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { Authorization: await getAuthHeader(user), "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<Record<string, unknown>>;
  };

  const run = async (...args: string[]) => (await git(dir, args)).toString().trimEnd();
  /** 作業中のブランチの履歴（古い順）。著者、日時、件名 */
  const log = async (...paths: string[]) =>
    (await run("log", "--reverse", "--format=%an|%aI|%s", "--", ...paths)).split("\n");
  const read = (path: string) => readFile(join(dir, path), "utf8");
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  };

  /** path への最初の応答の直後に、1 回だけ処理を実行する */
  const onceAfter = (path: string, action: () => Promise<unknown>) => {
    let done = false;
    afterResponse.push(async (requested) => {
      if (done || requested !== path) return;
      done = true;
      await action();
    });
  };

  /** 次の取得（/api/sync/）の要求を、通信の失敗にする */
  const failNextSync = () => {
    failSync = true;
  };

  return {
    app,
    db,
    api,
    dir,
    context,
    lines,
    send,
    run,
    log,
    read,
    write,
    onceAfter,
    failNextSync,
    requested,
    requestedUrls,
    missing,
    rewrite,
    pageLimit,
  };
}
