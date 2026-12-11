import { expect, test } from "@playwright/test";

// ブラウザで開く画面は Worker を通らないので、_headers で付けたヘッダーを確かめる。
// Sec-Fetch-Mode: navigate が無いと SPA のフォールバックは Worker を通り、app.ts のミドルウェアが付けてしまう
test("静的アセットと SPA の画面にも X-Robots-Tag を付け、robots.txt で全体のクロールを禁止する", async ({
  request,
  baseURL,
}) => {
  // workers.dev のプレビュー URL では、Cloudflare が X-Robots-Tag を noindex に置き換える
  // https://developers.cloudflare.com/workers/static-assets/headers/
  const expected = baseURL?.includes(".workers.dev") ? "noindex" : "noindex, nofollow, noarchive";
  for (const path of ["/", "/projects", "/robots.txt"]) {
    const res = await request.get(path, { headers: { "Sec-Fetch-Mode": "navigate" } });
    expect(res.headers()["x-robots-tag"], path).toBe(expected);
    if (path === "/robots.txt") expect(await res.text()).toContain("Disallow: /");
  }
});
