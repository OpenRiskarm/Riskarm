import type { ExecutionContext } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { KeyValueStore } from "./key-value";
import { createDemoServer } from "./server";

const ctx: ExecutionContext = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };

/** clearDelayMs で、IndexedDB の消去に時間がかかる場合を再現する */
function memoryStore({ clearDelayMs = 0 } = {}) {
  const map = new Map<string, unknown>();
  const store: KeyValueStore = {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    set: vi.fn(async (key: string, value: unknown) => {
      map.set(key, value);
    }),
    delMany: async (keys) => {
      for (const key of keys) map.delete(key);
    },
    clear: async () => {
      await new Promise((resolve) => setTimeout(resolve, clearDelayMs));
      map.clear();
    },
  };
  return store;
}

type DemoServer = ReturnType<typeof createDemoServer>;

async function send(
  server: DemoServer,
  method: string,
  path: string,
  token?: string,
  body?: unknown,
) {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return server.fetch(
    new Request(`http://demo.test${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    ctx,
  );
}

async function login(server: DemoServer) {
  const res = await send(server, "POST", "/api/auth/login", undefined, {
    username: "admin",
    password: "Password123!",
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

async function createDomain(server: DemoServer, token: string, name: string) {
  const res = await send(server, "POST", "/api/domains", token, {
    name,
    url: "https://demo.example.com",
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

async function domainNames(server: DemoServer, token: string) {
  const res = await send(server, "GET", "/api/domains", token);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { items: { name: string }[] };
  return body.items.map((domain) => domain.name);
}

describe("createDemoServer", () => {
  it("seed のユーザーでログインして作成したドメインが、同じ保存先から開き直しても残る", async () => {
    const store = memoryStore();
    const server = createDemoServer(store);
    const token = await login(server);
    await createDomain(server, token, "デモのドメイン");

    const reopened = createDemoServer(store);
    expect(await domainNames(reopened, token)).toContain("デモのドメイン");
  });

  it("行を変えたリクエストの後だけ保存する", async () => {
    const store = memoryStore();
    const server = createDemoServer(store);
    const token = await login(server);
    await createDomain(server, token, "保存の判定");
    const saves = () =>
      vi.mocked(store.set).mock.calls.filter(([key]) => key === "database").length;

    const afterCreate = saves();
    await domainNames(server, token);
    expect(saves()).toBe(afterCreate);

    // GET でも、読んだ印を書き込むので保存する
    expect((await send(server, "GET", "/api/sync/stamps", token)).status).toBe(200);
    expect(saves()).toBe(afterCreate + 1);
  });

  it("Content-Length のないリクエストでも scan-run のファイルをアップロードできる", async () => {
    const server = createDemoServer(memoryStore());
    const token = await login(server);
    const domainId = await createDomain(server, token, "スキャン");
    const run = await send(server, "POST", `/api/domains/${domainId}/scan-runs`, token, {
      tool: "nuclei",
      executedAt: "2026-10-01T10:00:00.000Z",
    });
    expect(run.status).toBe(201);
    const { id } = (await run.json()) as { id: number };

    const request = new Request(`http://demo.test/api/scan-runs/${id}/files?name=result.json`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: new TextEncoder().encode('{"ok":true}'),
    });
    expect(request.headers.get("content-length")).toBeNull();
    const res = await server.fetch(request, ctx);
    expect(res.status).toBe(201);
  });

  it("初期化すると作成したデータが消え、前のトークンは使えなくなる", async () => {
    const server = createDemoServer(memoryStore());
    const token = await login(server);
    await createDomain(server, token, "初期化で消える");

    await server.reset();

    expect((await send(server, "GET", "/api/domains", token)).status).toBe(401);
    expect(await domainNames(server, await login(server))).not.toContain("初期化で消える");
  });

  it("初期化の途中に届いたリクエストも、初期化した後の DB と secret を使う", async () => {
    const store = memoryStore({ clearDelayMs: 50 });
    const server = createDemoServer(store);
    await createDomain(server, await login(server), "初期化の前のドメイン");

    const resetting = server.reset();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const tokenDuringReset = login(server);
    await resetting;

    // Service Worker を起動し直しても、初期化の途中に作ったトークンを使える
    const restarted = createDemoServer(store);
    expect(await domainNames(restarted, await tokenDuringReset)).not.toContain(
      "初期化の前のドメイン",
    );
  });

  it("保存に失敗したら、次のリクエストで保存した内容から開き直す", async () => {
    const store = memoryStore();
    const server = createDemoServer(store);
    const token = await login(server);
    vi.mocked(store.set).mockRejectedValueOnce(new Error("QuotaExceededError"));
    await expect(createDomain(server, token, "保存できなかったドメイン")).rejects.toThrow(
      "QuotaExceededError",
    );

    expect(await domainNames(server, token)).not.toContain("保存できなかったドメイン");
  });

  it("保存に失敗した後に保存する同時のリクエストは、成功を返さない", async () => {
    const store = memoryStore();
    const server = createDemoServer(store);
    const token = await login(server);
    vi.mocked(store.set).mockRejectedValueOnce(new Error("QuotaExceededError"));

    const names = ["同時のドメイン 1", "同時のドメイン 2"];
    const responses = await Promise.all(
      names.map((name) =>
        send(server, "POST", "/api/domains", token, { name, url: "https://demo.example.com" }).then(
          (res) => res.status,
          () => 500,
        ),
      ),
    );

    expect(responses).toContain(500);
    // 成功を返したドメインは、開き直しても残っている
    const saved = await domainNames(createDemoServer(store), token);
    names.forEach((name, i) => {
      if (responses[i] === 201) expect(saved).toContain(name);
    });
  });
});
