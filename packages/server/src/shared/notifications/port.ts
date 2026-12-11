import type { FindingStatus } from "@riskarm/shared";
import type { z } from "zod";

/**
 * 通知イベント。発生した事実だけを運び、文面・エスケープ・リンク記法は各アダプタが組み立てる。
 * 呼び出し側のハンドラは通知先を知らないので、Slack やメールのアダプタを後から追加できる。
 */
export type NotificationEvent =
  | { kind: "auth.login.succeeded"; actor: string }
  | { kind: "auth.login.failed"; attemptedUsername: string }
  | { kind: "auth.logout"; actor: string }
  /** owner は管理者が他のユーザーのトークンを発行したときだけ付ける */
  | {
      kind: "apiToken.created";
      actor: string;
      name: string;
      owner?: string;
      admin?: true;
      readOnly?: true;
    }
  /** 管理者が他のユーザーのトークンを削除した。本人による削除は通知しない */
  | { kind: "apiToken.revoked"; actor: string; owner: string; name: string }
  | { kind: "user.roleChanged"; actor: string; user: string; isAdmin: boolean }
  | {
      kind: "domain.created" | "domain.updated" | "domain.restored" | "domain.deleted";
      actor: string;
      domain: { id: number; name: string };
    }
  | {
      kind: "domain.bulkCreated" | "domain.bulkDeleted" | "domain.bulkRestored";
      actor: string;
      count: number;
    }
  | {
      kind: "finding.created" | "finding.updated" | "finding.deleted" | "finding.restored";
      actor: string;
      finding: { id: number; title: string };
    }
  | {
      kind: "finding.statusChanged";
      actor: string;
      finding: { id: number; title: string };
      from: FindingStatus;
      to: FindingStatus;
    }
  | {
      kind: "finding.assigneeChanged";
      actor: string;
      finding: { id: number; title: string };
      assignee: string | null;
    }
  | {
      kind: "finding.reviewerChanged";
      actor: string;
      finding: { id: number; title: string };
      reviewer: string | null;
    }
  | { kind: "finding.bulkDeleted" | "finding.bulkRestored"; actor: string; count: number }
  | { kind: "finding.bulkAssigneeChanged"; actor: string; count: number; assignee: string | null }
  | { kind: "finding.bulkReviewerChanged"; actor: string; count: number; reviewer: string | null }
  | {
      kind: "endpoint.bulkImported";
      actor: string;
      domain: { id: number; name: string };
      created: number;
      skipped: number;
    }
  | {
      kind: "template.created" | "template.updated" | "template.deleted" | "template.restored";
      actor: string;
      template: { id: number; title: string };
    }
  | { kind: "template.bulkDeleted" | "template.bulkRestored"; actor: string; count: number };

/** 通知の送出口。feature ハンドラはこのインターフェースにだけ依存する */
export interface NotificationPort {
  publish(event: NotificationEvent): Promise<void>;
}

/** アダプタへ渡す実行時コンテキスト（リンクの組み立てに使う） */
export interface NotificationContext {
  baseUrl: string;
}

/** 設定画面が種別を知らずに入力欄を描画するための記述 */
export interface ChannelConfigField {
  name: string;
  label: string;
  /** password はUIでマスク表示する（Slack トークンや SMTP パスワード用） */
  type: "text" | "url" | "password";
  placeholder?: string;
  help?: string;
}

/**
 * 通知チャネルの実装。
 * 種別ごとの設定スキーマも実装側が持つため、
 * 設定APIは特定チャネルの知識を持たずに検証できる。
 */
export interface NotificationChannelAdapter<TConfig = unknown> {
  readonly type: string;
  readonly label: string;
  readonly configSchema: z.ZodType<TConfig>;
  readonly configFields: readonly ChannelConfigField[];
  send(event: NotificationEvent, config: TConfig, ctx: NotificationContext): Promise<void>;
}
