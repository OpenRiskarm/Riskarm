// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, apiFetchBlob, NetworkError } from "./client";

describe("apiFetchBlob", () => {
  beforeEach(() => {
    localStorage.setItem("riskarm_token", "tok");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("Bearer トークン付きで取得し、本文を Blob で返す", async () => {
    const fetchMock = vi.fn(
      async () => new Response("%PDF-1.7", { headers: { "Content-Type": "application/pdf" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const blob = await apiFetchBlob("/api/reports/domains/1/pdf");

    expect(await blob.text()).toBe("%PDF-1.7");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
  });

  it("失敗時は JSON を返す apiFetch と同じくサーバーの { error } を ApiError にする", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "PDF生成の上限に達しました" }, { status: 429 })),
    );

    const err = await apiFetchBlob("/api/reports/domains/1/pdf").catch((e) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(429);
    expect(err.message).toBe("PDF生成の上限に達しました");
  });

  it("通信自体の失敗は原因を保持した NetworkError にする", async () => {
    const cause = new TypeError("Failed to fetch");
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(cause)),
    );

    const err = await apiFetchBlob("/api/reports/domains/1/pdf").catch((e) => e);

    expect(err).toBeInstanceOf(NetworkError);
    expect(err.cause).toBe(cause);
  });

  it("401 ならトークンを消して未認証イベントを出す", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "x" }, { status: 401 })),
    );
    const listener = vi.fn();
    window.addEventListener("riskarm:unauthorized", listener);

    await apiFetchBlob("/api/reports/domains/1/pdf").catch(() => {});

    expect(localStorage.getItem("riskarm_token")).toBeNull();
    expect(listener).toHaveBeenCalled();
    window.removeEventListener("riskarm:unauthorized", listener);
  });

  it("401 が届く前に別のトークンでログインし直していたら、そのトークンを残して未認証イベントを出さない", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        // 古いトークンで送った要求の応答を待つ間に、ログインで新しいトークンを保存した
        localStorage.setItem("riskarm_token", "new-tok");
        return Response.json({ error: "x" }, { status: 401 });
      }),
    );
    const listener = vi.fn();
    window.addEventListener("riskarm:unauthorized", listener);

    await apiFetchBlob("/api/reports/domains/1/pdf").catch(() => {});

    expect(localStorage.getItem("riskarm_token")).toBe("new-tok");
    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener("riskarm:unauthorized", listener);
  });

  it("ログインの要求には保存済みのトークンを付けず、401 でもそのトークンを消さない", async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: "x" }, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/auth/login", { method: "POST", anonymous: true }).catch(() => {});

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
    expect(localStorage.getItem("riskarm_token")).toBe("tok");
  });
});
