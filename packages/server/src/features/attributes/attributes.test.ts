import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { attributes, domains, findingTemplates, perspectives } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { attributes as attributesRouter } from "./index";

async function setup() {
  const { app, db } = createTestApp({ routes: { "/api/attributes": attributesRouter } });
  await seedUsers(db, [MEMBER, ADMIN]);
  const member = { Authorization: await getAuthHeader(MEMBER) };
  const admin = { Authorization: await getAuthHeader(ADMIN) };
  const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const idOf = async (name: string) =>
    (await db.select().from(attributes).where(eq(attributes.name, name)))[0].id;
  return { app, db, member, admin, send, idOf };
}

describe("属性", () => {
  it("migration で入る初期の属性を名前の順に返す", async () => {
    const { app, member } = await setup();
    const body = await readJson(await app.request("/api/attributes", { headers: member }));
    expect(body.map((attribute: { name: string }) => attribute.name)).toEqual([
      "AWS",
      "CDN・リバースプロキシ",
      "GraphQL",
      "LLM",
      "XML",
      "クラウドストレージ",
      "ファイルアップロード",
      "利用者へのサブドメインの提供",
    ]);
  });

  it("管理者だけが追加・名前の変更・削除をでき、大文字・小文字だけが違う名前も含めて重複する名前は 409", async () => {
    const { member, admin, send, idOf } = await setup();
    expect((await send("POST", "/api/attributes", member, { name: "Next.js" })).status).toBe(403);

    const created = await send("POST", "/api/attributes", admin, { name: " Next.js " });
    expect(created.status).toBe(201);
    const { id } = await readJson(created);
    expect((await send("POST", "/api/attributes", admin, { name: "LLM" })).status).toBe(409);
    expect((await send("POST", "/api/attributes", admin, { name: "llm" })).status).toBe(409);

    expect((await send("PUT", `/api/attributes/${id}`, member, { name: "x" })).status).toBe(403);
    const renamed = await send("PUT", `/api/attributes/${id}`, admin, { name: "Nuxt" });
    expect(await readJson(renamed)).toMatchObject({ id, name: "Nuxt" });
    expect((await send("PUT", `/api/attributes/${id}`, admin, { name: "AWS" })).status).toBe(409);
    expect((await send("PUT", `/api/attributes/${id}`, admin, { name: "aws" })).status).toBe(409);
    expect((await send("PUT", "/api/attributes/999", admin, { name: "y" })).status).toBe(404);

    expect((await send("DELETE", `/api/attributes/${id}`, member)).status).toBe(403);
    expect((await send("DELETE", `/api/attributes/${id}`, admin)).status).toBe(200);
    expect((await send("DELETE", `/api/attributes/${id}`, admin)).status).toBe(404);
    expect((await send("POST", "/api/attributes", admin, { name: "Nuxt" })).status).toBe(201);
    expect(await idOf("Nuxt")).not.toBe(id);
  });

  it("使用数は管理者だけが取得でき、削除済みの診断観点・テンプレート・ドメインを数えない", async () => {
    const { app, db, member, admin, idOf } = await setup();
    const llm = await idOf("LLM");
    const aws = await idOf("AWS");
    await db.insert(findingTemplates).values([
      { id: 1, title: "t", attributeIds: [llm, aws] },
      { id: 2, title: "u", attributeIds: [aws], deleted: true },
    ]);
    await db.insert(perspectives).values([
      { id: 1, title: "p", attributeIds: [aws, llm] },
      { id: 2, title: "q", attributeIds: [aws] },
      { id: 3, title: "r", attributeIds: [aws], deleted: true },
    ]);
    await db.insert(domains).values([
      { id: 1, name: "d", attributeIds: [llm] },
      { id: 2, name: "e", attributeIds: [llm], deleted: true },
    ]);

    expect((await app.request("/api/attributes/usage", { headers: member })).status).toBe(403);
    expect(await readJson(await app.request("/api/attributes/usage", { headers: admin }))).toEqual({
      [aws]: { perspectives: 2, templates: 1, domains: 0 },
      [llm]: { perspectives: 1, templates: 1, domains: 1 },
    });
  });

  it("削除すると 3 つの表から id を除き、更新日時を変えない", async () => {
    const { db, admin, send, idOf } = await setup();
    const llm = await idOf("LLM");
    const aws = await idOf("AWS");
    await db.insert(findingTemplates).values({ id: 1, title: "t", attributeIds: [llm, aws] });
    await db.insert(perspectives).values([
      { id: 1, title: "p", attributeIds: [aws, llm], createdAt: "t0", updatedAt: "t0" },
      { id: 2, title: "q", attributeIds: [aws], createdAt: "t0", updatedAt: "t0" },
    ]);
    await db.insert(domains).values({ id: 1, name: "d", attributeIds: [llm] });

    expect((await send("DELETE", `/api/attributes/${llm}`, admin)).status).toBe(200);
    expect(await db.select({ ids: findingTemplates.attributeIds }).from(findingTemplates)).toEqual([
      { ids: [aws] },
    ]);
    expect(
      await db
        .select({ ids: perspectives.attributeIds, updatedAt: perspectives.updatedAt })
        .from(perspectives),
    ).toEqual([
      { ids: [aws], updatedAt: "t0" },
      { ids: [aws], updatedAt: "t0" },
    ]);
    expect(await db.select({ ids: domains.attributeIds }).from(domains)).toEqual([{ ids: [] }]);
  });

  it("一括削除は管理者だけができ、指定した属性をまとめて 3 つの表から除き、行ごとのバージョンは 1 つだけ上げる", async () => {
    const { db, member, admin, send, idOf } = await setup();
    const llm = await idOf("LLM");
    const aws = await idOf("AWS");
    const xml = await idOf("XML");
    await db.insert(findingTemplates).values({ id: 1, title: "t", attributeIds: [llm, xml, aws] });
    await db.insert(perspectives).values({ id: 1, title: "p", attributeIds: [aws, llm] });
    await db.insert(domains).values({ id: 1, name: "d", attributeIds: [llm, aws] });

    const path = "/api/attributes/bulk/delete";
    expect((await send("POST", path, member, { ids: [llm] })).status).toBe(403);
    const res = await send("POST", path, admin, { ids: [aws, llm, 99999] });
    expect(await readJson(res)).toEqual({ deletedIds: [aws, llm].sort((a, b) => a - b) });

    expect(
      await db.select({ id: attributes.id }).from(attributes).where(eq(attributes.id, llm)),
    ).toEqual([]);
    expect(
      await db
        .select({ ids: findingTemplates.attributeIds, version: findingTemplates.version })
        .from(findingTemplates),
    ).toEqual([{ ids: [xml], version: 2 }]);
    expect(await db.select({ ids: perspectives.attributeIds }).from(perspectives)).toEqual([
      { ids: [] },
    ]);
    expect(
      await db.select({ ids: domains.attributeIds, version: domains.version }).from(domains),
    ).toEqual([{ ids: [], version: 2 }]);
  });
});
