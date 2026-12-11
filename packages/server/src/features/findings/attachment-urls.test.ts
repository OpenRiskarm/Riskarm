import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains, findings as findingsTable } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { MEMBER, seedUsers } from "../../test/seed";
import { domains as domainsRouter } from "../domains";
import { findings } from "./index";

const KEY = "00000000-0000-0000-0000-0000000000aa.png";
const PLAIN_URL = `/api/attachments/${KEY}`;

async function createApp() {
  const { app, db } = createTestApp({
    routes: { "/api/findings": findings, "/api/domains": domainsRouter },
  });

  await seedUsers(db, [MEMBER]);
  await db.insert(domains).values({ id: 10, name: "Target", deleted: false });

  const token = await getToken(MEMBER);
  return { app, db, token };
}

describe("添付URLの署名付与と保存時の除去", () => {
  it("GET は署名付きURLを返すが、DB には素のURLのまま保存されている", async () => {
    const { app, db, token } = await createApp();
    await db.insert(findingsTable).values({
      id: 1,
      domainId: 10,
      title: "画像付き所見",
      description: `![図1](${PLAIN_URL})`,
      version: 1,
    });

    const res = await app.request("/api/findings/1", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);

    const body = await readJson(res);
    expect(body.description).toMatch(/\/api\/attachments\/[0-9a-f-]+\.png\?exp=\d+&sig=/);

    const [row] = await db.select().from(findingsTable).where(eq(findingsTable.id, 1));
    expect(row.description).toBe(`![図1](${PLAIN_URL})`);
  });

  it("署名付きURLを送り返して保存しても、DB には素のURLが入る", async () => {
    const { app, db, token } = await createApp();
    await db.insert(findingsTable).values({
      id: 1,
      domainId: 10,
      title: "画像付き所見",
      assignedUserId: 1,
      description: `![図1](${PLAIN_URL})`,
      version: 1,
    });

    // GET で受け取った署名付き本文をそのまま PUT する（編集画面の往復を再現）
    const getRes = await app.request("/api/findings/1", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const signedBody = await readJson(getRes);
    expect(signedBody.description).toContain("sig=");

    const putRes = await app.request("/api/findings/1", {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "画像付き所見",
        severity: "高",
        feasibility: "高",
        description: signedBody.description,
        version: 1,
      }),
    });
    expect(putRes.status).toBe(200);

    const [row] = await db.select().from(findingsTable).where(eq(findingsTable.id, 1));
    expect(row.description).toBe(`![図1](${PLAIN_URL})`);
    expect(row.description).not.toContain("sig=");
    expect(row.description).not.toContain("exp=");
  });

  it("進捗変更の応答にも署名が付く（画面のキャッシュがこの応答で上書きされるため）", async () => {
    const { app, db, token } = await createApp();
    await db.insert(findingsTable).values({
      id: 1,
      domainId: 10,
      title: "画像付き所見",
      assignedUserId: 1,
      description: `![図1](${PLAIN_URL})`,
      status: "NOT_STARTED",
      version: 1,
    });

    const res = await app.request("/api/findings/1/progress", {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "next", version: 1 }),
    });
    expect(res.status).toBe(200);

    const body = await readJson(res);
    expect(body.description).toMatch(/\/api\/attachments\/[0-9a-f-]+\.png\?exp=\d+&sig=/);
  });

  it("作成時に署名付きURLを送っても素のURLで保存される", async () => {
    const { app, db, token } = await createApp();

    const res = await app.request("/api/domains/10/findings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "新規",
        description: `![図1](${PLAIN_URL}?exp=9999999999&sig=${"AAAA_bbbb-cccc".padEnd(43, "x")})`,
      }),
    });
    expect(res.status).toBe(201);

    const created = await readJson(res);
    const [row] = await db.select().from(findingsTable).where(eq(findingsTable.id, created.id));
    expect(row.description).toBe(`![図1](${PLAIN_URL})`);
  });
});
