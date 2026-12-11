import type React from "react";
import { useParams } from "react-router";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { domainTabs } from "../../../shared/domain-outlet";
import { useAuth } from "../../auth/auth-context";

/** ドメイン詳細の見出しのボタンの文字。スケルトンのボタンを読み込み後のボタンと同じ幅にするため、両方で使う */
export const DOMAIN_ACTION_LABELS = {
  edit: "編集",
  vulnerabilities: "脆弱性リスト",
  report: "報告書のプレビュー",
} as const;

/**
 * ドメイン詳細の読み込み中のスケルトン。タブは id だけで決まるので実際のタブを描き、読み込み後に見出しとタブの位置を動かさない。
 * 削除済みかは読み込むまで分からないので、知らせの帯は置かない（削除済みのドメインを開く頻度は低い）。
 * 「…」（削除）は管理者にだけ出るので、スケルトンでも管理者にだけ置く
 */
export const DomainDetailSkeleton: React.FC = () => {
  const domainId = Number.parseInt(useParams<{ id: string }>().id ?? "", 10);
  const { user } = useAuth();
  return (
    <PageSkeleton
      actions={Object.values(DOMAIN_ACTION_LABELS)}
      menu={Boolean(user?.isAdmin)}
      // id が数でない URL はこの後にエラーの画面になるので、タブのリンクを作らない
      tabs={Number.isNaN(domainId) || domainTabs(domainId)}
    />
  );
};
