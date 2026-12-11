import { ADMIN_REQUIRED, READ_ONLY_TOKEN, SESSION_REQUIRED } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { RiskarmApi } from "./api";

describe("RiskarmApi のエラー", () => {
  it("送信できなかったときは fetch の cause を含める", async () => {
    const api = new RiskarmApi("https://riskarm.test", "rk_x", async () => {
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
    });
    await expect(api.json("GET", "/api/auth/check")).rejects.toThrow(
      /GET \/api\/auth\/check.*ECONNREFUSED.*RISKARM_URL/,
    );
  });

  it("409 は version の競合のときだけ、取り込みと送信のやり直しを補足する", async () => {
    const conflict = (code: string) =>
      new RiskarmApi("https://riskarm.test", "rk_x", async () =>
        Response.json({ error: "競合", code }, { status: 409 }),
      );
    await expect(conflict("version").json("PUT", "/api/findings/1")).rejects.toThrow(
      /riskarm pull で最新の内容を取り込んで/,
    );
    await expect(conflict("duplicate").json("PUT", "/api/endpoints/1")).rejects.toThrow(
      /^PUT \/api\/endpoints\/1 が 409 を返しました: 競合$/,
    );
  });

  it("403 は code で理由を見分け、管理者用の操作、ブラウザでだけ行える操作、読み取り専用のトークンに補足を付ける", async () => {
    const forbidden = (body: object) =>
      new RiskarmApi("https://riskarm.test", "rk_x", async () =>
        Response.json(body, { status: 403 }),
      );
    await expect(forbidden(ADMIN_REQUIRED).json("POST", "/api/users")).rejects.toThrow(
      /管理者の APIトークンが必要です/,
    );
    await expect(forbidden(SESSION_REQUIRED).json("GET", "/api/api-tokens")).rejects.toThrow(
      /ブラウザから操作してください/,
    );
    await expect(forbidden(READ_ONLY_TOKEN).json("POST", "/api/domains")).rejects.toThrow(
      /読み取り専用にせずに作成した/,
    );
    // 文面が同じでも code が無ければ補足しない
    await expect(
      forbidden({ error: ADMIN_REQUIRED.error }).json("POST", "/api/users"),
    ).rejects.toThrow(new RegExp(`^POST /api/users が 403 を返しました: ${ADMIN_REQUIRED.error}$`));
  });

  it("紐づけられない診断項目と遷移フローの ID をエラー文に含める", async () => {
    const api = new RiskarmApi("https://riskarm.test", "rk_x", async () =>
      Response.json(
        { error: "見つかりません", testItemIds: [15, 999], flowIds: [3] },
        { status: 400 },
      ),
    );
    await expect(api.json("PUT", "/api/findings/1")).rejects.toThrow(
      /見つかりません.*testItemIds: 15, 999.*flowIds: 3/,
    );
  });

  it("JSON でない応答はメソッドとパスを含めて知らせる", async () => {
    const api = new RiskarmApi(
      "https://riskarm.test/riskarm/",
      "rk_x",
      async (input) =>
        new Response(`<html>${(input as Request).url}</html>`, {
          headers: { "Content-Type": "text/html" },
        }),
    );
    // サブパスの配信先でも、パスを連結して送る
    await expect(api.json("GET", "/api/auth/check")).rejects.toThrow(
      /GET \/api\/auth\/check の応答が JSON ではありません（text\/html）.*riskarm\.test\/riskarm\/api\/auth\/check/,
    );
  });
});
