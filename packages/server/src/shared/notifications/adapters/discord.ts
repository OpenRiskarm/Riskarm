import { FINDING_STATUS_LABELS } from "@riskarm/shared";
import { z } from "zod";
import type { NotificationChannelAdapter, NotificationContext, NotificationEvent } from "../port";

const WEBHOOK_TIMEOUT_MS = 5000;
const BOT_USERNAME = "Riskarm";

export const discordConfigSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .min(1, "Discord Webhook URLを入力してください")
    .max(500, "Discord Webhook URLは500文字以内で入力してください")
    .refine(
      (val) => val.startsWith("https://discord.com/api/webhooks/"),
      "Discord Webhook URL（https://discord.com/api/webhooks/...）を入力してください",
    ),
});

export type DiscordConfig = z.infer<typeof discordConfigSchema>;

/**
 * Discord のメンション爆撃と記法崩しを防ぐエスケープ。
 */
export function sanitizeDiscordText(text: string): string {
  return (
    text
      .replace(/@/g, "@​")
      .replace(/\[/g, "［")
      .replace(/\]/g, "］")
      .replace(/</g, "＜")
      .replace(/>/g, "＞")
      // コードフェンス・強調・スポイラーで後続の文面を飲み込ませない
      .replace(/[`*_~|#\\]/g, "\\$&")
      .replace(/[\r\n]+/g, " ")
      .trim()
  );
}

/**
 * baseUrl（APP_BASE_URL）が未設定ならリンクにせずラベルだけを出し、信用できないオリジンのリンクを通知に混ぜない。
 */
function linkTo(label: string, path: string, baseUrl: string): string {
  const safeLabel = sanitizeDiscordText(label);
  return baseUrl ? `[${safeLabel}](${baseUrl}${path})` : safeLabel;
}

export function renderDiscordMessage(event: NotificationEvent, ctx: NotificationContext): string {
  const { baseUrl } = ctx;
  const link = (label: string, path: string) => linkTo(label, path, baseUrl);

  switch (event.kind) {
    case "auth.login.succeeded":
      return `${sanitizeDiscordText(event.actor)}がログインしました。`;
    case "auth.login.failed":
      return `${sanitizeDiscordText(event.attemptedUsername)}でのログインに失敗しました。`;
    case "auth.logout":
      return `${sanitizeDiscordText(event.actor)}がログアウトしました。`;
    case "apiToken.created": {
      const owner = event.owner === undefined ? "" : ` ${sanitizeDiscordText(event.owner)} の`;
      const kind = `${event.readOnly ? "読み取り専用の " : ""}${event.admin ? "管理者の権限を持つ APIトークン" : "APIトークン"}`;
      return `${sanitizeDiscordText(event.actor)}が${owner} ${kind} ${sanitizeDiscordText(event.name)} を発行しました。`;
    }
    case "apiToken.revoked":
      return `${sanitizeDiscordText(event.actor)}が ${sanitizeDiscordText(event.owner)} の APIトークン ${sanitizeDiscordText(event.name)} を削除しました。`;
    case "user.roleChanged": {
      const result = event.isAdmin ? "管理者にしました" : "管理者から外しました";
      return `${sanitizeDiscordText(event.actor)}が ${sanitizeDiscordText(event.user)} を${result}。`;
    }

    case "domain.created":
    case "domain.updated":
    case "domain.restored": {
      const action = {
        "domain.created": "追加",
        "domain.updated": "編集",
        "domain.restored": "復元",
      }[event.kind];
      return `${sanitizeDiscordText(event.actor)} が ドメイン ${link(event.domain.name, `/domains/${event.domain.id}`)} を${action}しました。`;
    }
    case "domain.deleted":
      // 削除済みリソースへのリンクは張らない
      return `${sanitizeDiscordText(event.actor)} が ドメイン ${sanitizeDiscordText(event.domain.name)} を削除しました。`;
    case "domain.bulkCreated":
      return `${sanitizeDiscordText(event.actor)}が ${event.count}件のドメインをインポートしました。 ${link("ドメイン一覧", "/domains")}`;
    case "domain.bulkDeleted":
    case "domain.bulkRestored": {
      const action = event.kind === "domain.bulkDeleted" ? "削除" : "復元";
      return `${sanitizeDiscordText(event.actor)} が ${event.count}件のドメインを一括${action}しました。 ${link("ドメイン一覧", "/domains")}`;
    }

    case "finding.created":
    case "finding.updated":
    case "finding.deleted":
    case "finding.restored": {
      const action = {
        "finding.created": "作成",
        "finding.updated": "編集",
        "finding.deleted": "削除",
        "finding.restored": "復元",
      }[event.kind];
      return `${sanitizeDiscordText(event.actor)} がFinding ${link(event.finding.title, `/findings/${event.finding.id}`)} を${action}しました。`;
    }
    case "finding.statusChanged": {
      const from = FINDING_STATUS_LABELS[event.from];
      const to = FINDING_STATUS_LABELS[event.to];
      return `${sanitizeDiscordText(event.actor)} がFinding ${link(event.finding.title, `/findings/${event.finding.id}`)} の進捗を ${from} から ${to} に変更しました。`;
    }
    case "finding.assigneeChanged": {
      const assignee = sanitizeDiscordText(event.assignee ?? "未割当");
      return `${sanitizeDiscordText(event.actor)} がFinding ${link(event.finding.title, `/findings/${event.finding.id}`)} の担当者を ${assignee} に変更しました。`;
    }
    case "finding.reviewerChanged": {
      const reviewer = sanitizeDiscordText(event.reviewer ?? "未割当");
      return `${sanitizeDiscordText(event.actor)} がFinding ${link(event.finding.title, `/findings/${event.finding.id}`)} のレビュアーを ${reviewer} に変更しました。`;
    }
    case "finding.bulkDeleted":
    case "finding.bulkRestored": {
      const action = event.kind === "finding.bulkDeleted" ? "削除" : "復元";
      return `${sanitizeDiscordText(event.actor)} が ${event.count}件のFindingを一括${action}しました。 ${link("Finding一覧", "/findings")}`;
    }
    case "finding.bulkAssigneeChanged": {
      const assignee = sanitizeDiscordText(event.assignee ?? "未割当");
      return `${sanitizeDiscordText(event.actor)} が ${event.count}件のFindingの担当者を ${assignee} に変更しました。 ${link("Finding一覧", "/findings")}`;
    }
    case "finding.bulkReviewerChanged": {
      const reviewer = sanitizeDiscordText(event.reviewer ?? "未割当");
      return `${sanitizeDiscordText(event.actor)} が ${event.count}件のFindingのレビュアーを ${reviewer} に変更しました。 ${link("Finding一覧", "/findings")}`;
    }

    case "endpoint.bulkImported": {
      const skipped = event.skipped > 0 ? `（重複 ${event.skipped}件は除外）` : "";
      return `${sanitizeDiscordText(event.actor)} が ドメイン ${sanitizeDiscordText(event.domain.name)} に${link("エンドポイント", `/domains/${event.domain.id}/endpoints`)}を ${event.created}件インポートしました${skipped}。`;
    }

    case "template.created":
    case "template.updated":
    case "template.restored": {
      const action = {
        "template.created": "作成",
        "template.updated": "編集",
        "template.restored": "復元",
      }[event.kind];
      return `${sanitizeDiscordText(event.actor)} が テンプレート ${link(event.template.title, `/templates/${event.template.id}`)} を${action}しました。`;
    }
    case "template.deleted":
      // 削除済みのテンプレートの詳細は管理者しか開けないので、一覧へ誘導する
      return `${sanitizeDiscordText(event.actor)} が テンプレート [${sanitizeDiscordText(event.template.title)}] を削除しました。 ${link("テンプレート一覧", "/templates")}`;
    case "template.bulkDeleted":
    case "template.bulkRestored": {
      const action = event.kind === "template.bulkDeleted" ? "削除" : "復元";
      return `${sanitizeDiscordText(event.actor)} が ${event.count}件のテンプレートを一括${action}しました。 ${link("テンプレート一覧", "/templates")}`;
    }
  }
}

export const discordChannelAdapter: NotificationChannelAdapter<DiscordConfig> = {
  type: "discord",
  label: "Discord",
  configSchema: discordConfigSchema,
  configFields: [
    {
      name: "webhookUrl",
      label: "Webhook URL",
      type: "url",
      placeholder: "https://discord.com/api/webhooks/...",
      help: "サーバー設定 > 連携サービス > ウェブフック で発行したURLを貼り付けます。",
    },
  ],

  async send(event, config, ctx) {
    const res = await fetch(config.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: BOT_USERNAME,
        content: renderDiscordMessage(event, ctx),
      }),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });

    if (!res.ok) {
      // Discord は原因（無効トークン・レート制限など）を JSON で返すので、切り分けられるよう本文も残す
      const body = await res.text().catch(() => "");
      throw new Error(
        `Discord webhook responded with status ${res.status}: ${body.slice(0, 500)}`.trim(),
      );
    }
  },
};
