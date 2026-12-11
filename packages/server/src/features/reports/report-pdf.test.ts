import { eq } from "drizzle-orm";
import { verify } from "hono/jwt";
import { describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../../app";
import { domains, endpoints, findings, perspectives, settings, testItems } from "../../db/schema";
import { MemoryStorageAdapter } from "../../shared/storage/adapter";
import {
  createTestApp,
  getAuthHeader,
  readJson,
  TEST_JWT_SECRET,
  type TestUser,
} from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { reports as reportsRouter } from "./index";
import { PdfRenderError, type PdfRenderer } from "./pdf-renderer";

const BASE_URL = "https://riskarm.test";
const FAKE_PDF = new TextEncoder().encode("%PDF-1.7 fake");

function createFakeRenderer(impl?: PdfRenderer["render"]) {
  const render = vi.fn<PdfRenderer["render"]>(impl ?? (async () => FAKE_PDF));
  return { render };
}

async function setup(
  options: {
    env?: Partial<AppEnv["Bindings"]>;
    renderer?: ReturnType<typeof createFakeRenderer>;
  } = {},
) {
  const storage = new MemoryStorageAdapter();
  const renderer = options.renderer ?? createFakeRenderer();
  const { app, db } = createTestApp({
    routes: { "/api/reports": reportsRouter },
    storage,
    pdfRenderer: renderer,
    env: { APP_BASE_URL: BASE_URL, ...options.env },
  });

  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domains).values([
    { id: 1, name: "対象サイト", surveyItems: ["Web診断"] },
    { id: 2, name: "削除済みサイト", deleted: true },
    { id: 3, name: "指摘なしサイト" },
  ]);
  await db.insert(findings).values([
    { id: 10, domainId: 1, title: "XSS", riskLevel: "高" },
    { id: 11, domainId: 1, title: "削除済み指摘", deleted: true },
    { id: 12, domainId: 1, title: "未検出", notFound: true },
  ]);
  await db.insert(settings).values({ id: 1, reportTitle: "診断結果_{{domain.name}}" });

  return { app, db, storage, renderer };
}

async function requestPdf(
  app: Awaited<ReturnType<typeof setup>>["app"],
  path: string,
  user: TestUser = MEMBER,
) {
  // 本番と同じく、描画先（APP_BASE_URL）と同じオリジンへのリクエストとして送る
  return app.request(`${BASE_URL}${path}`, {
    headers: { Authorization: await getAuthHeader(user) },
  });
}

describe("GET /api/reports/*/pdf", () => {
  it("未認証は 401", async () => {
    const { app, renderer } = await setup();
    for (const path of ["/api/reports/domains/1/pdf", "/api/reports/findings/10/pdf"]) {
      const res = await app.request(path);
      expect(res.status).toBe(401);
    }
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it("存在しない、または非管理者が削除済みを要求すると 404（キャッシュより先に判定する）", async () => {
    const { app, renderer } = await setup();
    // 管理者が生成して R2 に残っていても、非管理者には見せない
    expect((await requestPdf(app, "/api/reports/domains/2/pdf", ADMIN)).status).toBe(200);
    expect((await requestPdf(app, "/api/reports/findings/11/pdf", ADMIN)).status).toBe(200);

    for (const path of [
      "/api/reports/domains/999/pdf",
      "/api/reports/domains/2/pdf",
      "/api/reports/findings/999/pdf",
      "/api/reports/findings/11/pdf",
    ]) {
      const res = await requestPdf(app, path);
      expect(res.status, path).toBe(404);
    }
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it("初回は生成し、内容が同じなら 2 回目は R2 から返してブラウザを起動しない", async () => {
    const { app, renderer } = await setup();

    const first = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(first.status).toBe(200);
    expect(first.headers.get("Content-Type")).toBe("application/pdf");
    expect(first.headers.get("X-Report-Cache")).toBe("miss");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(FAKE_PDF);

    const second = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Report-Cache")).toBe("hit");
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(FAKE_PDF);

    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it("指摘・設定・クライアントのビルドが変わると再生成する", async () => {
    let shell = "<script src='/assets/index-A.js'></script>";
    const assets = { fetch: vi.fn(async () => new Response(shell)) } as unknown as Fetcher;
    const { app, db, renderer } = await setup({ env: { ASSETS: assets } });
    const path = "/api/reports/domains/1/pdf";

    await requestPdf(app, path);
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("hit");

    await db.update(findings).set({ title: "XSS（更新）" }).where(eq(findings.id, 10));
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("miss");

    await db.update(settings).set({ reportTitle: "新タイトル_{{domain.name}}" });
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("miss");

    shell = "<script src='/assets/index-B.js'></script>";
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("miss");

    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("hit");
    expect(renderer.render).toHaveBeenCalledTimes(4);
  });

  it("脆弱性リストもヘッダーの設定が変わると再生成する", async () => {
    const { app, db } = await setup();
    const path = "/api/reports/domains/1/vulnerabilities/pdf";

    await requestPdf(app, path);
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("hit");

    await db.update(settings).set({ reportHeaderColorEnd: "#ffffff" });
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("miss");
  });

  it("脆弱性リストは形式ごとの画面を描画し、形式ごとにキャッシュする", async () => {
    const { app, renderer } = await setup();
    const basic = "/api/reports/domains/1/vulnerabilities/pdf";
    const detailed = `${basic}?columns=detailed`;

    await requestPdf(app, basic);
    expect((await requestPdf(app, detailed)).headers.get("X-Report-Cache")).toBe("miss");
    expect((await requestPdf(app, basic)).headers.get("X-Report-Cache")).toBe("hit");
    expect((await requestPdf(app, detailed)).headers.get("X-Report-Cache")).toBe("hit");
    expect(renderer.render.mock.calls.map(([url]) => url)).toEqual([
      `${BASE_URL}/domains/1/vulnerabilities`,
      `${BASE_URL}/domains/1/vulnerabilities?columns=detailed`,
    ]);
  });

  it("標準の脆弱性リストは、紙面に出ない説明が変わっても再生成しない", async () => {
    const { app, db } = await setup();
    const basic = "/api/reports/domains/1/vulnerabilities/pdf";
    const detailed = `${basic}?columns=detailed`;
    await requestPdf(app, basic);
    await requestPdf(app, detailed);

    await db.update(findings).set({ description: "新しい説明" }).where(eq(findings.id, 10));
    expect((await requestPdf(app, basic)).headers.get("X-Report-Cache")).toBe("hit");
    expect((await requestPdf(app, detailed)).headers.get("X-Report-Cache")).toBe("miss");
  });

  it("付録に載る診断項目の結果が変わると再生成する", async () => {
    const { app, db, renderer } = await setup();
    await db.insert(endpoints).values({ id: 1, domainId: 1, method: "GET", path: "/" });
    await db.insert(perspectives).values({ id: 1, title: "XSS" });
    await db.insert(testItems).values({ id: 1, domainId: 1, endpointId: 1, perspectiveId: 1 });
    const path = "/api/reports/domains/1/pdf";

    await requestPdf(app, path);
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("hit");

    await db.update(testItems).set({ result: "VULNERABLE" }).where(eq(testItems.id, 1));
    expect((await requestPdf(app, path)).headers.get("X-Report-Cache")).toBe("miss");
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it("ドメインと指摘単体は別々にキャッシュする", async () => {
    const { app, renderer } = await setup();
    await requestPdf(app, "/api/reports/domains/1/pdf");
    const res = await requestPdf(app, "/api/reports/findings/10/pdf");
    expect(res.headers.get("X-Report-Cache")).toBe("miss");
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it("指摘 0 件のドメインでも生成できる", async () => {
    const { app } = await setup();
    const res = await requestPdf(app, "/api/reports/domains/3/pdf");
    expect(res.status).toBe(200);
  });

  it("APP_BASE_URL のプレビュー画面を、要求者の短命トークンで描画する（Host ヘッダは信用しない）", async () => {
    const { app, renderer } = await setup();
    await app.request(`${BASE_URL}/api/reports/domains/1/pdf`, {
      headers: { Authorization: await getAuthHeader(MEMBER), Host: "evil.example" },
    });
    await requestPdf(app, "/api/reports/findings/10/pdf");

    const [[domainUrl, token], [findingUrl]] = renderer.render.mock.calls;
    expect(domainUrl).toBe(`${BASE_URL}/domains/1/report`);
    expect(findingUrl).toBe(`${BASE_URL}/findings/10/report`);

    const payload = await verify(token, TEST_JWT_SECRET, "HS256");
    expect(payload).toMatchObject({ id: MEMBER.id, username: MEMBER.username, isAdmin: false });
    const now = Math.floor(Date.now() / 1000);
    expect(payload.exp).toBeGreaterThan(now);
    expect(payload.exp).toBeLessThanOrEqual(now + 5 * 60);
  });

  it("日本語タイトルを Content-Disposition に入れ、ASCII の代替名も付ける", async () => {
    const { app, db } = await setup();
    await db.update(settings).set({ reportTitle: "診断結果'(1)*!_{{domain.name}}" });
    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="report.pdf"; filename*=UTF-8''${encodeURIComponent("診断結果")}%27%281%29%2A%21_${encodeURIComponent("対象サイト")}.pdf`,
    );
  });

  it("ブラウザの上限に当たったら 429 と Retry-After を返し、R2 に書かない", async () => {
    const renderer = createFakeRenderer(async () => {
      throw new PdfRenderError("rate_limited", "429 Browser time limit exceeded for today");
    });
    const { app, storage } = await setup({ renderer });
    const putSpy = vi.spyOn(storage, "put");

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.status).toBe(429);
    // 次に取得できる時刻が分からないときの既定値
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await readJson(res)).error).toContain("PDF生成の上限");
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("次に取得できるまでの時間が分かれば Retry-After に使う", async () => {
    const renderer = createFakeRenderer(async () => {
      throw new PdfRenderError("rate_limited", "429", { retryAfterSeconds: 13 });
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { app } = await setup({ renderer });

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("13");
    expect((await readJson(res)).error).toContain("13秒");
  });

  it("描画に失敗したら 502 を返し、R2 に書かない。ログに詳細を残す", async () => {
    const renderer = createFakeRenderer(async () => {
      throw new PdfRenderError("failed", "レポート画面がエラーを表示しました: 500");
    });
    const { app, storage } = await setup({ renderer });
    const putSpy = vi.spyOn(storage, "put");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.status).toBe(502);
    expect(putSpy).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("レポート画面がエラーを表示しました");
    errorSpy.mockRestore();
  });

  it("R2 への保存に失敗しても、生成できた PDF は返してログに残す", async () => {
    const { app, storage } = await setup();
    vi.spyOn(storage, "put").mockRejectedValue(new Error("R2 put failure"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Report-Cache")).toBe("store-failed");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(FAKE_PDF);
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("R2 put failure");
    errorSpy.mockRestore();
  });

  it("描画先と別オリジンからの要求（pnpm dev:remote）はキャッシュを読み書きしない", async () => {
    // ローカルの dist とデプロイ済みの画面は別物なので、ハッシュが描画内容を表さない
    const { app, storage, renderer } = await setup();
    const getSpy = vi.spyOn(storage, "get");
    const putSpy = vi.spyOn(storage, "put");

    const res = await app.request("http://localhost:8787/api/reports/domains/1/pdf", {
      headers: { Authorization: await getAuthHeader(MEMBER) },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Report-Cache")).toBe("bypass");
    expect(renderer.render).toHaveBeenCalledWith(
      `${BASE_URL}/domains/1/report`,
      expect.any(String),
    );
    expect(getSpy).not.toHaveBeenCalled();
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("SPA の index.html を読めないときは、ビルドの変化を検知できないのでキャッシュを使わない", async () => {
    const assets = {
      fetch: vi.fn(async () => new Response("", { status: 500 })),
    } as unknown as Fetcher;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { app, storage } = await setup({ env: { ASSETS: assets } });
    const putSpy = vi.spyOn(storage, "put");

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Report-Cache")).toBe("bypass");
    expect(putSpy).not.toHaveBeenCalled();
    expect(warnSpy.mock.calls.flat().join(" ")).toContain("index.html");
    warnSpy.mockRestore();
  });

  it("描画する画面のビルドが無ければ、ブラウザを起動せずに 503 で知らせる（pnpm build 前のローカル）", async () => {
    const assets = {
      fetch: vi.fn(async () => new Response("", { status: 404 })),
    } as unknown as Fetcher;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, renderer } = await setup({ env: { ASSETS: assets } });

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");

    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toContain("pnpm build");
    expect(renderer.render).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("BROWSER バインディングが無い環境では 503", async () => {
    const storage = new MemoryStorageAdapter();
    const { app, db } = createTestApp({
      routes: { "/api/reports": reportsRouter },
      storage,
      env: { APP_BASE_URL: BASE_URL },
    });
    await seedUsers(db, [MEMBER]);
    await db.insert(domains).values({ id: 1, name: "D" });

    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.status).toBe(503);
    expect((await readJson(res)).error).toContain("PDF生成は無効");
  });

  it("APP_BASE_URL が未設定なら 503（描画先を推測しない）", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, renderer } = await setup({ env: { APP_BASE_URL: undefined } });
    const res = await requestPdf(app, "/api/reports/domains/1/pdf");
    expect(res.status).toBe(503);
    expect(renderer.render).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
