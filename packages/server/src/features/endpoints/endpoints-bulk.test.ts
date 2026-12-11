import { asc } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, endpoints } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { ADMIN, seedUsers } from "../../test/seed";
import { endpoints as endpointsRouter } from "./index";

const ORIGIN = "https://a.example.com";
const deletedAt = "2026-09-02T00:00:00.000Z";

async function setup(rows: (typeof endpoints.$inferInsert)[]) {
  const { app, db } = createTestApp({ routes: { "/api/endpoints": endpointsRouter } });
  await seedUsers(db, [ADMIN]);
  await db.insert(domains).values({ id: 1, name: "D", url: `${ORIGIN}/app` });
  await db.insert(endpoints).values(rows);
  const token = await getToken(ADMIN);
  const restore = async (ids: number[]) => {
    const res = await app.request("/api/endpoints/bulk/restore", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    return { status: res.status, body: await readJson(res) };
  };
  const state = () =>
    db
      .select({ id: endpoints.id, origin: endpoints.origin, deleted: endpoints.deleted })
      .from(endpoints)
      .orderBy(asc(endpoints.id));
  return { restore, state };
}

const row = (id: number, path: string, values: Partial<typeof endpoints.$inferInsert> = {}) => ({
  id,
  domainId: 1,
  method: "GET",
  path,
  deleted: true,
  deletedAt,
  ...values,
});

describe("POST /api/endpoints/bulk/restore", () => {
  it("単体の復元と同じく、ドメインのオリジンと同じ明示のオリジンは空にそろえ、空のオリジンの有効な行があれば明示のまま復元する", async () => {
    const { restore, state } = await setup([
      row(1, "/a", { origin: ORIGIN }),
      row(2, "/b", { origin: ORIGIN }),
      row(3, "/b", { deleted: false, deletedAt: null }),
    ]);
    expect(await restore([1, 2])).toEqual({ status: 200, body: { restoredIds: [1, 2] } });
    expect(await state()).toEqual([
      { id: 1, origin: "", deleted: false },
      { id: 2, origin: ORIGIN, deleted: false },
      { id: 3, origin: "", deleted: false },
    ]);
  });

  it("同じキーの有効な行がある行と、同じ要求の中で先に復元した行とキーが重なる行は復元せず、ほかは復元する", async () => {
    const { restore, state } = await setup([
      // 有効な行 4 と同じキー
      row(1, "/dup"),
      // 同じ要求の中の 2 件が同じキー（削除済みの行どうしは一意索引に含まれない）
      row(2, "/same"),
      row(3, "/same"),
      row(4, "/dup", { deleted: false, deletedAt: null }),
      // 同じ要求の中で先に空のオリジンの行を復元するので、明示のオリジンのまま復元する
      row(5, "/rel"),
      row(6, "/rel", { origin: ORIGIN }),
    ]);
    expect(await restore([1, 2, 3, 5, 6])).toEqual({
      status: 200,
      body: { restoredIds: [2, 5, 6] },
    });
    expect(await state()).toEqual([
      { id: 1, origin: "", deleted: true },
      { id: 2, origin: "", deleted: false },
      { id: 3, origin: "", deleted: true },
      { id: 4, origin: "", deleted: false },
      { id: 5, origin: "", deleted: false },
      { id: 6, origin: ORIGIN, deleted: false },
    ]);
  });
});
