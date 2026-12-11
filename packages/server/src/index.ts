import { createApp } from "./app";
import { apiRoutes } from "./routes";

const app = createApp();

for (const [path, router] of Object.entries(apiRoutes)) {
  app.route(path, router);
}

// 未定義の API パスは JSON の 404 を返す（200 + index.html では API クライアントが失敗を検出できない）
app.all("/api/*", (c) => c.json({ error: "指定された API はありません" }, 404));

app.get("*", async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("ページが見つかりません", 404);
});

export default app;
