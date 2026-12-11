import { FindingStatus } from "@riskarm/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NotificationContext, NotificationEvent } from "../port";
import { discordChannelAdapter, renderDiscordMessage, sanitizeDiscordText } from "./discord";

const ctx: NotificationContext = { baseUrl: "https://riskarm.test" };
const WEBHOOK = "https://discord.com/api/webhooks/1/abc";

function render(event: NotificationEvent): string {
  return renderDiscordMessage(event, ctx);
}

const domain = { id: 4, name: "example.com" };
const finding = { id: 7, title: "SQLi" };
const template = { id: 9, title: "XSS" };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sanitizeDiscordText", () => {
  it("メンション爆撃を無効化する", () => {
    // @ の直後にゼロ幅スペースを差し込むため everyone として解決されない
    const sanitized = sanitizeDiscordText("@everyone @here <@&123>");
    expect(sanitized).not.toMatch(/@(everyone|here|&)/);
  });

  it("リンク記法とタグを全角へ倒す", () => {
    expect(sanitizeDiscordText("[label](http://evil) <script>")).toBe(
      "［label］(http://evil) ＜script＞",
    );
  });

  it("改行を空白にまとめ、前後の空白を除く", () => {
    expect(sanitizeDiscordText("  a\r\n\nb  ")).toBe("a b");
  });

  it("コードフェンス・強調・スポイラーで後続の文面を飲み込ませない", () => {
    // ``` が閉じないと以降の文面ごとコードブロックに吸われ、通知の意味が変わる
    expect(sanitizeDiscordText("```")).toBe("\\`\\`\\`");
    expect(sanitizeDiscordText("||secret|| *bold* _it_ ~s~ #ch")).toBe(
      "\\|\\|secret\\|\\| \\*bold\\* \\_it\\_ \\~s\\~ \\#ch",
    );
  });
});

describe("renderDiscordMessage（baseUrl 未設定時）", () => {
  it("信用できるオリジンが無ければリンクを張らずラベルだけ出す", () => {
    // APP_BASE_URL 未設定時に Host ヘッダへフォールバックしないため baseUrl は空になる
    const message = renderDiscordMessage(
      { kind: "finding.created", actor: "alice", finding },
      { baseUrl: "" },
    );

    expect(message).toBe("alice がFinding SQLi を作成しました。");
    expect(message).not.toContain("](");
  });
});

describe("renderDiscordMessage", () => {
  it.each([
    [
      "auth.login.succeeded",
      { kind: "auth.login.succeeded", actor: "alice" },
      "aliceがログインしました。",
    ],
    [
      "auth.login.failed",
      { kind: "auth.login.failed", attemptedUsername: "bob" },
      "bobでのログインに失敗しました。",
    ],
    ["auth.logout", { kind: "auth.logout", actor: "alice" }, "aliceがログアウトしました。"],
    [
      "apiToken.created",
      { kind: "apiToken.created", actor: "alice", name: "CLI" },
      "aliceが APIトークン CLI を発行しました。",
    ],
    [
      "apiToken.created（他のユーザーのトークン）",
      { kind: "apiToken.created", actor: "admin", owner: "bob", name: "CLI" },
      "adminが bob の APIトークン CLI を発行しました。",
    ],
    [
      "apiToken.revoked",
      { kind: "apiToken.revoked", actor: "admin", owner: "bob", name: "CLI" },
      "adminが bob の APIトークン CLI を削除しました。",
    ],
    [
      "user.roleChanged（管理者にする）",
      { kind: "user.roleChanged", actor: "admin", user: "bob", isAdmin: true },
      "adminが bob を管理者にしました。",
    ],
    [
      "user.roleChanged（管理者から外す）",
      { kind: "user.roleChanged", actor: "admin", user: "bob", isAdmin: false },
      "adminが bob を管理者から外しました。",
    ],
    [
      "domain.created",
      { kind: "domain.created", actor: "alice", domain },
      "alice が ドメイン [example.com](https://riskarm.test/domains/4) を追加しました。",
    ],
    [
      "domain.updated",
      { kind: "domain.updated", actor: "alice", domain },
      "alice が ドメイン [example.com](https://riskarm.test/domains/4) を編集しました。",
    ],
    [
      "domain.restored",
      { kind: "domain.restored", actor: "alice", domain },
      "alice が ドメイン [example.com](https://riskarm.test/domains/4) を復元しました。",
    ],
    [
      "domain.deleted",
      { kind: "domain.deleted", actor: "alice", domain },
      "alice が ドメイン example.com を削除しました。",
    ],
    [
      "domain.bulkCreated",
      { kind: "domain.bulkCreated", actor: "alice", count: 12 },
      "aliceが 12件のドメインをインポートしました。 [ドメイン一覧](https://riskarm.test/domains)",
    ],
    [
      "domain.bulkDeleted",
      { kind: "domain.bulkDeleted", actor: "alice", count: 2 },
      "alice が 2件のドメインを一括削除しました。 [ドメイン一覧](https://riskarm.test/domains)",
    ],
    [
      "domain.bulkRestored",
      { kind: "domain.bulkRestored", actor: "alice", count: 2 },
      "alice が 2件のドメインを一括復元しました。 [ドメイン一覧](https://riskarm.test/domains)",
    ],
    [
      "finding.created",
      { kind: "finding.created", actor: "alice", finding },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) を作成しました。",
    ],
    [
      "finding.updated",
      { kind: "finding.updated", actor: "alice", finding },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) を編集しました。",
    ],
    [
      "finding.deleted",
      { kind: "finding.deleted", actor: "alice", finding },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) を削除しました。",
    ],
    [
      "finding.restored",
      { kind: "finding.restored", actor: "alice", finding },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) を復元しました。",
    ],
    [
      "finding.statusChanged",
      {
        kind: "finding.statusChanged",
        actor: "alice",
        finding,
        from: FindingStatus.WIP,
        to: FindingStatus.COMPLETED,
      },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) の進捗を 診断中 から レビュー待ち に変更しました。",
    ],
    [
      "finding.assigneeChanged",
      { kind: "finding.assigneeChanged", actor: "alice", finding, assignee: "bob" },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) の担当者を bob に変更しました。",
    ],
    [
      "finding.reviewerChanged",
      { kind: "finding.reviewerChanged", actor: "alice", finding, reviewer: "bob" },
      "alice がFinding [SQLi](https://riskarm.test/findings/7) のレビュアーを bob に変更しました。",
    ],
    [
      "finding.bulkDeleted",
      { kind: "finding.bulkDeleted", actor: "alice", count: 3 },
      "alice が 3件のFindingを一括削除しました。 [Finding一覧](https://riskarm.test/findings)",
    ],
    [
      "finding.bulkRestored",
      { kind: "finding.bulkRestored", actor: "alice", count: 3 },
      "alice が 3件のFindingを一括復元しました。 [Finding一覧](https://riskarm.test/findings)",
    ],
    [
      "finding.bulkAssigneeChanged",
      { kind: "finding.bulkAssigneeChanged", actor: "alice", count: 2, assignee: "bob" },
      "alice が 2件のFindingの担当者を bob に変更しました。 [Finding一覧](https://riskarm.test/findings)",
    ],
    [
      "finding.bulkReviewerChanged",
      { kind: "finding.bulkReviewerChanged", actor: "alice", count: 2, reviewer: null },
      "alice が 2件のFindingのレビュアーを 未割当 に変更しました。 [Finding一覧](https://riskarm.test/findings)",
    ],
    [
      "endpoint.bulkImported",
      { kind: "endpoint.bulkImported", actor: "alice", domain, created: 10, skipped: 2 },
      "alice が ドメイン example.com に[エンドポイント](https://riskarm.test/domains/4/endpoints)を 10件インポートしました（重複 2件は除外）。",
    ],
    [
      "template.created",
      { kind: "template.created", actor: "alice", template },
      "alice が テンプレート [XSS](https://riskarm.test/templates/9) を作成しました。",
    ],
    [
      "template.updated",
      { kind: "template.updated", actor: "alice", template },
      "alice が テンプレート [XSS](https://riskarm.test/templates/9) を編集しました。",
    ],
    [
      "template.deleted",
      { kind: "template.deleted", actor: "alice", template },
      "alice が テンプレート [XSS] を削除しました。 [テンプレート一覧](https://riskarm.test/templates)",
    ],
    [
      "template.restored",
      { kind: "template.restored", actor: "alice", template },
      "alice が テンプレート [XSS](https://riskarm.test/templates/9) を復元しました。",
    ],
    [
      "template.bulkDeleted",
      { kind: "template.bulkDeleted", actor: "alice", count: 2 },
      "alice が 2件のテンプレートを一括削除しました。 [テンプレート一覧](https://riskarm.test/templates)",
    ],
    [
      "template.bulkRestored",
      { kind: "template.bulkRestored", actor: "alice", count: 2 },
      "alice が 2件のテンプレートを一括復元しました。 [テンプレート一覧](https://riskarm.test/templates)",
    ],
  ] as [string, NotificationEvent, string][])("%s の文面", (_kind, event, expected) => {
    expect(render(event)).toBe(expected);
  });

  it("担当者・レビュアーの解除は未割当と表示する", () => {
    expect(
      render({ kind: "finding.assigneeChanged", actor: "a", finding, assignee: null }),
    ).toContain("担当者を 未割当 に");
    expect(
      render({ kind: "finding.reviewerChanged", actor: "a", finding, reviewer: null }),
    ).toContain("レビュアーを 未割当 に");
  });

  it("ポートへ渡された生の名前をアダプタ側でエスケープする", () => {
    // 呼び出し側はサニタイズを知らない。エスケープの責務はアダプタにある。
    const message = render({
      kind: "finding.created",
      actor: "@everyone",
      finding: { id: 7, title: "[click](http://evil)" },
    });

    expect(message).not.toMatch(/@everyone/);
    expect(message).toContain("［click］(http://evil)");
    // リンク先は所見URLのままで、タイトル由来のURLに乗っ取られない
    expect(message).toContain("](https://riskarm.test/findings/7)");
  });
});

describe("discordChannelAdapter", () => {
  it("Webhook URL を検証する", () => {
    expect(discordChannelAdapter.configSchema.safeParse({ webhookUrl: WEBHOOK }).success).toBe(
      true,
    );
    expect(
      discordChannelAdapter.configSchema.safeParse({ webhookUrl: "https://example.com/hook" })
        .success,
    ).toBe(false);
    expect(discordChannelAdapter.configSchema.safeParse({}).success).toBe(false);
  });

  it("Riskarm 名義で content を POST する", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));

    await discordChannelAdapter.send(
      { kind: "auth.logout", actor: "alice" },
      { webhookUrl: WEBHOOK },
      ctx,
    );

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(WEBHOOK);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({
      username: "Riskarm",
      content: "aliceがログアウトしました。",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("Webhook がエラーを返したら握りつぶさず投げる", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 404 }));

    await expect(
      discordChannelAdapter.send(
        { kind: "auth.logout", actor: "alice" },
        { webhookUrl: WEBHOOK },
        ctx,
      ),
    ).rejects.toThrow("404");
  });
});
