import type { RouteDetail, RouteSummary } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { apiRoutes } from "../../routes";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { seedUsers } from "../../test/seed";

const alice = { id: 1, username: "alice", isAdmin: false };
const createFinding = { method: "POST", path: "/api/domains/:domainId/findings" };

async function setup() {
  const { app, db } = createTestApp({ routes: apiRoutes });
  await seedUsers(db, [alice]);
  const headers = { Authorization: await getAuthHeader(alice) };
  const get = (query = "") => app.request(`/api/routes${query}`, { headers });
  const detail = (route: { method: string; path: string }) =>
    get(`?${new URLSearchParams({ method: route.method, path: route.path })}`);
  return { app, get, detail };
}

describe("ルート一覧", () => {
  it("認証なしは 401", async () => {
    const { app } = await setup();
    expect((await app.request("/api/routes")).status).toBe(401);
  });

  it("ハンドラーのあるルートだけを、入力の種類と一緒に返す", async () => {
    const { get } = await setup();
    const res = await get();
    expect(res.status).toBe(200);
    const routes = await readJson<RouteSummary[]>(res);

    expect(routes).toContainEqual({ ...createFinding, inputs: ["param", "json"] });
    expect(routes).toContainEqual({ method: "GET", path: "/api/routes", inputs: ["query"] });
    expect(routes.filter((r) => r.method === "ALL" || r.path.endsWith("/*"))).toEqual([]);
  });

  it("method と path を指定すると入力の JSON Schema を返す", async () => {
    const { detail } = await setup();
    const res = await detail(createFinding);
    expect(res.status).toBe(200);
    const body = await readJson<RouteDetail>(res);

    expect(body).toMatchObject(createFinding);
    expect(body.param?.properties).toHaveProperty("domainId");
    expect(body.json?.properties).toHaveProperty("title");
    expect(body.query).toBeUndefined();
  });

  it("一覧の pageSize は受け付ける値の一覧を返す", async () => {
    const { detail } = await setup();
    const res = await detail({ method: "GET", path: "/api/domains/:domainId/endpoints" });
    const body = await readJson<RouteDetail>(res);

    expect(body.query?.properties?.pageSize).toMatchObject({ enum: [25, 50, 100], default: 50 });
  });

  it("該当するルートがなければ 404、method と path の片方だけは 400", async () => {
    const { get, detail } = await setup();
    const missing = await detail({ method: "POST", path: "/api/nothing" });
    expect(missing.status).toBe(404);
    expect(await readJson(missing)).toEqual({ error: expect.any(String) });
    expect((await get("?method=POST")).status).toBe(400);
  });

  it("一覧のすべてのルートで入力の JSON Schema を返せる", async () => {
    const { get, detail } = await setup();
    const routes = await readJson<RouteSummary[]>(await get());
    const failed: string[] = [];
    for (const route of routes) {
      const res = await detail(route);
      if (res.status !== 200) {
        failed.push(`${route.method} ${route.path}: ${res.status} ${await res.text()}`);
      }
    }
    expect(failed).toEqual([]);
  });
});
