import type React from "react";
import { Navigate, useParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { useAuth } from "../../auth/auth-context";
import { useUserQuery } from "../../users/use-users";
import { ApiTokenManager } from "../components/api-token-manager";

/** 管理者が他のユーザーのトークンを扱う画面。自分のトークンは個人設定の画面で扱う */
export const UserApiTokensPage: React.FC = () => {
  const userId = Number.parseInt(useParams<{ id: string }>().id ?? "", 10);
  const { user: currentUser } = useAuth();
  const userQuery = useUserQuery(userId);

  if (userId === currentUser?.id) {
    return <Navigate to="/account/api-tokens" replace />;
  }

  if (userQuery.isLoading) {
    return <PageSkeleton />;
  }
  if (userQuery.error || !userQuery.data) {
    return (
      <ErrorState
        error={userQuery.error}
        notFoundMessage="ユーザーが見つかりません。"
        back={{ to: "/users", label: "ユーザーに戻る" }}
      />
    );
  }

  const title = `${userQuery.data.username}のAPIトークン`;
  return (
    <div>
      <PageHeader
        title={title}
        breadcrumbs={[{ label: "ユーザー", to: "/users" }, { label: title }]}
      />
      {/* 別のユーザーへ移ったときに、前のユーザーのトークンの平文や入力を残さない */}
      <ApiTokenManager key={userId} owner={userId} />
    </div>
  );
};
