import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { findingTemplates } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { MEMBER, seedUsers } from "../../test/seed";
import { templates } from "./index";

const KEY = "00000000-0000-0000-0000-0000000000bb.png";
const PLAIN_URL = `/api/attachments/${KEY}`;
const SIGNED = /\/api\/attachments\/[0-9a-f-]+\.png\?exp=\d+&sig=/;

async function createApp() {
  const { app, db } = createTestApp({ routes: { "/api/templates": templates } });

  await seedUsers(db, [MEMBER]);

  const token = await getToken(MEMBER);
  return { app, db, token };
}

async function insertTemplate(db: Awaited<ReturnType<typeof createApp>>["db"]) {
  await db.insert(findingTemplates).values({
    id: 1,
    title: "画像付きテンプレート",
    description: `![図1](${PLAIN_URL})`,
  });
}

describe("テンプレート応答の添付URL署名", () => {
  it("GET /:id は署名付きURLを返す", async () => {
    const { app, db, token } = await createApp();
    await insertTemplate(db);

    const res = await app.request("/api/templates/1", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect((await readJson(res)).description).toMatch(SIGNED);
  });

  it("POST の応答は署名付きURL、DB には素のURLが入る", async () => {
    const { app, db, token } = await createApp();

    const res = await app.request("/api/templates", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "新規", description: `![図1](${PLAIN_URL})` }),
    });
    expect(res.status).toBe(201);

    const created = await readJson(res);
    expect(created.description).toMatch(SIGNED);

    const [row] = await db
      .select()
      .from(findingTemplates)
      .where(eq(findingTemplates.id, created.id));
    expect(row.description).toBe(`![図1](${PLAIN_URL})`);
  });

  it("PUT の応答は署名付きURLを返す", async () => {
    const { app, db, token } = await createApp();
    await insertTemplate(db);

    const res = await app.request("/api/templates/1", {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "更新", description: `![図1](${PLAIN_URL})` }),
    });
    expect(res.status).toBe(200);
    expect((await readJson(res)).description).toMatch(SIGNED);
  });
});
