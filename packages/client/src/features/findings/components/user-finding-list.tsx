import type React from "react";
import { useParams } from "react-router";
import type { UserFindingRole } from "../../../shared/api/list-filters";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { fillColumnClass } from "../../../shared/components/styles";
import { useUserQuery } from "../../users/use-users";
import { useUserFindingsQuery } from "../use-findings";
import { FindingTable, useFindingListParams } from "./finding-table";

const TITLES: Record<UserFindingRole, string> = {
  findings: "の担当Finding",
  reviews: "のレビュー待ち",
};

const EMPTY_MESSAGES: Record<UserFindingRole, string> = {
  findings: "担当Findingはまだありません。",
  reviews: "レビュー待ちのFindingはありません。",
};

// 担当者の一覧では担当者の列、レビュー待ちの一覧ではレビュアーと進捗の列がすべて同じ値になる
const HIDDEN_COLUMNS = {
  findings: ["assignee"],
  reviews: ["reviewer", "status"],
} as const;

/** 担当 Finding とレビュー待ちの共通の一覧 */
export const UserFindingList: React.FC<{ kind: UserFindingRole }> = ({ kind }) => {
  const { id } = useParams<{ id: string }>();
  const userId = Number.parseInt(id || "", 10);
  const { data: user, isLoading, error } = useUserQuery(userId);
  const list = useFindingListParams(HIDDEN_COLUMNS[kind]);
  const query = useUserFindingsQuery(userId, kind, list.params);

  if (isLoading) {
    return <PageSkeleton breadcrumbs={false} />;
  }

  if (error || !user) {
    return (
      <ErrorState
        error={error}
        notFoundMessage="ユーザーが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }

  return (
    <div className={fillColumnClass}>
      <PageHeader title={`${user.username}${TITLES[kind]}`} />
      <FindingTable
        query={query}
        list={list}
        hide={HIDDEN_COLUMNS[kind]}
        emptyMessage={EMPTY_MESSAGES[kind]}
      />
    </div>
  );
};
