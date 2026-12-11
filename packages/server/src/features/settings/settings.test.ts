import { DEFAULT_REPORT_HEADER } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { settings as settingsTable } from "../../db/schema";
import { createTestApp, getAuthHeader, readJson } from "../../test/create-test-app";
import { ADMIN, MEMBER, seedUsers } from "../../test/seed";
import { settings as settingsRouter } from "./index";

async function createSettingsTestApp() {
  const { app, db, sqlite } = createTestApp({
    routes: { "/api/settings": settingsRouter },
  });

  await seedUsers(db, [
    {
      id: 1,
      username: "member",
      isAdmin: false,
    },
    {
      id: 2,
      username: "admin1",
      isAdmin: true,
    },
  ]);

  return { app, db, sqlite };
}

describe("Settings API", () => {
  describe("GET /api/settings", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createSettingsTestApp();
      const res = await app.request("/api/settings");
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-admin member accesses", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/settings", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(403);
    });

    it("returns default settings for admin when no record exists", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const res = await app.request("/api/settings", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(1);
      expect(data.reportTitle).toBe("脆弱性診断結果_{{domain.name}}");
      expect(data.notFoundPrefix).toBe("[未検出]");
      expect(data.sessionTtlDays).toBe(7);
    });

    it("読み取りでは設定行を書き込まない", async () => {
      // 読み取りに INSERT ... ON CONFLICT を使うと、報告書を表示するたびに D1 へ書き込む
      const { app, db } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      await app.request("/api/settings", { headers: { Authorization: authHeader } });

      expect(await db.select().from(settingsTable)).toHaveLength(0);
    });
  });

  // Finding の一覧や詳細は一般のユーザーも見るので、表示に使う値だけを返す
  describe("GET /api/settings/display", () => {
    it("ログインしていれば管理者でなくても、表示に使う値だけを読める", async () => {
      const { app, db } = await createSettingsTestApp();
      await db
        .insert(settingsTable)
        .values({ id: 1, reportTitle: "社外秘", notFoundPrefix: "【未】" });
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/settings/display", {
        headers: { Authorization: authHeader },
      });

      expect(res.status).toBe(200);
      expect(await readJson(res)).toEqual({ notFoundPrefix: "【未】" });
      expect((await app.request("/api/settings/display")).status).toBe(401);
    });
  });

  describe("PUT /api/settings", () => {
    it("returns 401 when not authenticated", async () => {
      const { app } = await createSettingsTestApp();
      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "New Title",
          notFoundPrefix: "[なし]",
        }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when non-admin member attempts to update", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(MEMBER);

      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reportTitle: "New Title",
          notFoundPrefix: "[なし]",
        }),
      });

      expect(res.status).toBe(403);
    });

    it("updates settings successfully for admin even if no record existed initially", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reportTitle: "診断レポート_{{domain.name}}",
          notFoundPrefix: "[問題なし]",
          reportAuthor: " 株式会社サンプル ",
          sessionTtlDays: 30,
          ...DEFAULT_REPORT_HEADER,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(data.id).toBe(1);
      expect(data.reportTitle).toBe("診断レポート_{{domain.name}}");
      expect(data.notFoundPrefix).toBe("[問題なし]");
      expect(data.reportAuthor).toBe("株式会社サンプル");
      expect(data.sessionTtlDays).toBe(30);

      const getRes = await app.request("/api/settings", {
        headers: { Authorization: authHeader },
      });
      const getData = await readJson(getRes);
      expect(getData.reportTitle).toBe("診断レポート_{{domain.name}}");
    });

    it("ロゴは署名を外して保存し、応答では署名付きの URL を返す", async () => {
      const { app, db } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);
      const logo = "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";

      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "診断レポート",
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
          reportHeaderLogo: `${logo}?exp=1&sig=${"A".repeat(43)}`,
        }),
      });

      expect(res.status).toBe(200);
      expect((await readJson(res)).reportHeaderLogo).toMatch(
        new RegExp(`^${logo}\\?exp=\\d+&sig=`),
      );
      const [saved] = await db.select().from(settingsTable);
      expect(saved.reportHeaderLogo).toBe(logo);
    });

    it("帯の色の短い形や全角の値は #rrggbb にして保存する", async () => {
      const { app, db } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "診断レポート",
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
          reportHeaderColorStart: "#abc",
          reportHeaderColorEnd: "＃ＡＢＣ１２３",
        }),
      });

      expect(res.status).toBe(200);
      const [saved] = await db.select().from(settingsTable);
      expect(saved.reportHeaderColorStart).toBe("#aabbcc");
      expect(saved.reportHeaderColorEnd).toBe("#abc123");
    });

    it("通知先の設定は settings のDTOに含めない（チャネルは別API）", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reportTitle: "診断レポート",
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
        }),
      });

      expect(res.status).toBe(200);
      const data = await readJson(res);
      expect(Object.keys(data).sort()).toEqual(
        [
          "id",
          "notFoundPrefix",
          "reportAuthor",
          ...Object.keys(DEFAULT_REPORT_HEADER),
          "reportTitle",
          "sessionTtlDays",
        ].sort(),
      );
    });

    it("制御構文らしき文字列はそのまま保存される（テンプレートエンジンは使っていない）", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const reportTitle = "タイトル_{% for item in items %}";
      const res = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle,
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
        }),
      });

      expect(res.status).toBe(200);
      expect((await readJson(res)).reportTitle).toBe(reportTitle);
    });

    it("rejects inputs exceeding max length limits or whitespace-only", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);

      const resTooLongTitle = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "a".repeat(256),
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
        }),
      });
      expect(resTooLongTitle.status).toBe(400);

      const resTooLongPrefix = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "有効なタイトル",
          notFoundPrefix: "b".repeat(101),
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
        }),
      });
      expect(resTooLongPrefix.status).toBe(400);

      const resWhitespaceOnly = await app.request("/api/settings", {
        method: "PUT",
        headers: { Authorization: authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: "   ",
          notFoundPrefix: "[未検出]",
          reportAuthor: "",
          sessionTtlDays: 7,
          ...DEFAULT_REPORT_HEADER,
        }),
      });
      expect(resWhitespaceOnly.status).toBe(400);
    });

    it("ログインの有効期間は 1 から 90 までの整数の日数だけを受け付ける", async () => {
      const { app } = await createSettingsTestApp();
      const authHeader = await getAuthHeader(ADMIN);
      const put = (sessionTtlDays: unknown) =>
        app.request("/api/settings", {
          method: "PUT",
          headers: { Authorization: authHeader, "Content-Type": "application/json" },
          body: JSON.stringify({
            reportTitle: "タイトル",
            notFoundPrefix: "[未検出]",
            reportAuthor: "",
            sessionTtlDays,
            ...DEFAULT_REPORT_HEADER,
          }),
        });

      for (const invalid of [0, 91, 1.5, "7", null]) {
        expect((await put(invalid)).status, String(invalid)).toBe(400);
      }
      expect((await put(1)).status).toBe(200);
      expect((await put(90)).status).toBe(200);
    });
  });
});
