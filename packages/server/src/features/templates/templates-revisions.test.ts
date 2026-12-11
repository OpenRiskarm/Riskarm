import { VERSION_CONFLICT } from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { attributes, findingTemplates, revisions } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { attributes as attributesRouter } from "../attributes";
import { templates } from "./index";

async function setup() {
  const { app, db } = createTestApp({
    routes: { "/api/templates": templates, "/api/attributes": attributesRouter },
  });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(attributes).values({ id: 100, name: "履歴のテスト用" });
  await db.insert(findingTemplates).values({ id: 1, title: "XSS", description: "説明" });
  const tokens = { member: await getToken(MEMBER), admin: await getToken(ADMIN) };
  const send = async (token: keyof typeof tokens, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${tokens[token]}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await readJson(res) };
  };
  const rows = () => db.select().from(revisions).where(eq(revisions.entityType, "template"));
  return { db, send, rows };
}

describe("テンプレートの更新履歴", () => {
  it("更新で変わった項目を残してバージョンを上げ、バージョンの内容を返す", async () => {
    const { db, send } = await setup();

    await send("member", "PUT", "/api/templates/1", {
      title: "XSS（反射型）",
      attributeIds: [100],
    });

    const template = await db.select().from(findingTemplates).get();
    expect(template?.version).toBe(2);
    const list = await send("member", "GET", "/api/templates/1/revisions");
    expect(list.body).toMatchObject({
      currentVersion: 2,
      oldestVersion: 1,
      createdAt: null,
      items: [{ version: 2, changedFields: ["title", "attributeIds"] }],
    });
    const v1 = await send("member", "GET", "/api/templates/1/revisions/1");
    expect(v1.body.snapshot).toMatchObject({ title: "XSS", attributeIds: [], description: "説明" });
  });

  it("属性の削除で外した属性も、バージョンを上げて残す", async () => {
    const { db, send } = await setup();
    await send("member", "PUT", "/api/templates/1", { attributeIds: [100] });

    expect((await send("admin", "DELETE", "/api/attributes/100")).status).toBe(200);

    expect((await db.select().from(findingTemplates).get())?.version).toBe(3);
    const list = await send("member", "GET", "/api/templates/1/revisions");
    expect(list.body.items).toMatchObject([
      { version: 3, changedFields: ["attributeIds"], user: { id: ADMIN.id } },
      { version: 2, changedFields: ["attributeIds"] },
    ]);
    const v2 = await send("member", "GET", "/api/templates/1/revisions/2");
    expect(v2.body.snapshot.attributeIds).toEqual([100]);
  });

  it("削除と復元を更新履歴に残し、削除済みの更新履歴は管理者だけが読める", async () => {
    const { send } = await setup();
    await send("member", "PUT", "/api/templates/1", { title: "A" });

    await send("admin", "DELETE", "/api/templates/1");
    expect((await send("member", "GET", "/api/templates/1/revisions")).status).toBe(404);
    expect((await send("member", "GET", "/api/templates/1/revisions/1")).status).toBe(404);
    await send("admin", "PUT", "/api/templates/1/restore");

    const list = await send("member", "GET", "/api/templates/1/revisions");
    expect(list.body).toMatchObject({
      currentVersion: 4,
      items: [
        { version: 4, changedFields: ["deleted"] },
        { version: 3, changedFields: ["deleted"] },
        { version: 2, changedFields: ["title"] },
      ],
    });
    // 削除を記録する前のバージョンは、削除されていないものとして読む
    const v1 = await send("member", "GET", "/api/templates/1/revisions/1");
    expect(v1.body.snapshot).toMatchObject({ title: "XSS", deleted: false });
    const v3 = await send("member", "GET", "/api/templates/1/revisions/3");
    expect(v3.body.snapshot).toMatchObject({ title: "A", deleted: true });
  });

  it("version を送ると、一致するときだけ更新し、一致しなければ 409 にして履歴も残さない", async () => {
    const { db, send, rows } = await setup();

    const updated = await send("member", "PUT", "/api/templates/1", { title: "A", version: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ title: "A", version: 2 });

    const stale = await send("member", "PUT", "/api/templates/1", { title: "B", version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual(VERSION_CONFLICT);
    expect(await db.select().from(findingTemplates).get()).toMatchObject({
      title: "A",
      version: 2,
    });
    expect(await rows()).toHaveLength(1);

    const missing = await send("member", "PUT", "/api/templates/999", { title: "B", version: 1 });
    expect(missing.status).toBe(404);
  });
});
