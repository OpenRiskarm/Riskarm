import {
  DEFAULT_REPORT_SECTIONS,
  reportConfigResponseSchema,
  VERSION_CONFLICT,
} from "@riskarm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { domains as domainsTable, settings } from "../../db/schema";
import { createTestApp, getToken, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { domains } from "./index";

const IMAGE = "/api/attachments/0b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.png";

async function setup() {
  const { app, db } = createTestApp({ routes: { "/api/domains": domains } });
  await seedUsers(db, [MEMBER, ADMIN]);
  await db.insert(domainsTable).values([
    { id: 1, name: "active" },
    { id: 2, name: "deleted", deleted: true, deletedAt: "2026-09-02T00:00:00.000Z" },
  ]);
  await db.insert(settings).values({ id: 1, reportAuthor: "株式会社サンプル" });
  const member = {
    Authorization: `Bearer ${await getToken(MEMBER)}`,
  };
  const admin = {
    Authorization: `Bearer ${await getToken(ADMIN)}`,
  };
  const get = async (id: number, headers = member) =>
    app.request(`/api/domains/${id}/report-config`, { headers });
  const put = async (id: number, body: unknown, headers = member) =>
    app.request(`/api/domains/${id}/report-config`, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, db, member, admin, get, put };
}

describe("ドメインの報告書の設定", () => {
  it("未設定なら既定の構成と、システム設定の作成者を既定値として返す", async () => {
    const { get } = await setup();
    const res = await get(1);
    expect(res.status).toBe(200);
    expect(reportConfigResponseSchema.parse(await readJson(res))).toEqual({
      layout: "standard",
      author: null,
      sections: DEFAULT_REPORT_SECTIONS,
      defaultAuthor: "株式会社サンプル",
      version: 1,
    });
  });

  it("保存した設定を返し、本文の添付 URL は署名を除いて保存する", async () => {
    const { db, put } = await setup();
    // GET の応答は署名付き URL になるので、それを送り返した状態を作る
    const withSignature = `![](${IMAGE}?exp=9999999999&sig=${"a".repeat(43)})`;
    const sections = [
      { kind: "text", title: "はじめに", body: withSignature, pageBreakBefore: true },
      { kind: "summary" },
      { kind: "findings" },
      { kind: "appendix", enabled: false },
    ];

    const res = await put(1, { layout: "cover", author: " 診断 太郎 ", sections, version: 1 });
    expect(res.status).toBe(200);

    const [row] = await db.select().from(domainsTable).where(eq(domainsTable.id, 1));
    expect(row.reportLayout).toBe("cover");
    expect(row.reportAuthor).toBe("診断 太郎");
    expect(row.reportSections?.[0]).toEqual({ ...sections[0], body: `![](${IMAGE})` });
  });

  it("ドメインの応答には報告書の設定を含めない（報告書の設定の API だけが返す）", async () => {
    const { app, member, put } = await setup();
    await put(1, { layout: "cover", author: "a", sections: DEFAULT_REPORT_SECTIONS, version: 1 });
    const domain = await readJson(await app.request("/api/domains/1", { headers: member }));
    expect(domain.name).toBe("active");
    expect(domain).not.toHaveProperty("reportSections");
    expect(domain).not.toHaveProperty("reportConfigVersion");
  });

  it("空の作成者は未設定（システム設定を使う）として保存する", async () => {
    const { db, put } = await setup();
    await put(1, {
      layout: "standard",
      author: " ",
      sections: DEFAULT_REPORT_SECTIONS,
      version: 1,
    });
    const [row] = await db.select().from(domainsTable).where(eq(domainsTable.id, 1));
    expect(row.reportAuthor).toBeNull();
  });

  it("組み込みのセクションが欠けた構成は保存できない", async () => {
    const { put } = await setup();
    const res = await put(1, {
      layout: "standard",
      author: null,
      sections: [{ kind: "summary" }],
      version: 1,
    });
    expect(res.status).toBe(400);
  });

  it("削除済みのドメインは、管理者だけが読み書きできる", async () => {
    const { get, put, admin } = await setup();
    const body = {
      layout: "standard",
      author: null,
      sections: DEFAULT_REPORT_SECTIONS,
      version: 1,
    };
    expect((await get(2)).status).toBe(404);
    expect((await put(2, body)).status).toBe(404);
    expect((await get(2, admin)).status).toBe(200);
    expect((await put(2, body, admin)).status).toBe(200);
  });

  it("バージョンが一致したときだけ保存してバージョンを進め、古いバージョンは 409 で拒む", async () => {
    const { db, put } = await setup();
    const body = { layout: "cover", author: null, sections: DEFAULT_REPORT_SECTIONS };

    const saved = await put(1, { ...body, version: 1 });
    expect(saved.status).toBe(200);
    expect((await readJson(saved)).version).toBe(2);

    const stale = await put(1, { ...body, layout: "standard", version: 1 });
    expect(stale.status).toBe(409);
    expect(await readJson(stale)).toEqual(VERSION_CONFLICT);
    const [row] = await db.select().from(domainsTable).where(eq(domainsTable.id, 1));
    expect(row).toMatchObject({ reportLayout: "cover", reportConfigVersion: 2 });
  });

  it("見えないドメインはバージョンが違っても 404 を返し、管理者には削除済みのドメインでも 409 を返す", async () => {
    const { put, admin } = await setup();
    const body = { layout: "standard", author: null, sections: DEFAULT_REPORT_SECTIONS };
    expect((await put(2, { ...body, version: 5 })).status).toBe(404);
    expect((await put(99, { ...body, version: 1 })).status).toBe(404);
    expect((await put(2, { ...body, version: 5 }, admin)).status).toBe(409);
  });

  it("version の無い更新は 400 で拒む", async () => {
    const { put } = await setup();
    const body = { layout: "standard", author: null, sections: DEFAULT_REPORT_SECTIONS };
    expect((await put(1, body)).status).toBe(400);
  });
});
