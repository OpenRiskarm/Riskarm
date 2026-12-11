import type React from "react";
import { Outlet } from "react-router";
import { AdminBadge } from "../../../shared/components/badge";
import { PageHeader } from "../../../shared/components/page-header";
import { useAuth } from "../../auth/auth-context";

/** 個人設定（パスワード・APIトークン）。サイドバーのユーザー名から開く */
export const AccountLayout: React.FC = () => {
  const { user } = useAuth();
  return (
    <div>
      <PageHeader
        title="個人設定"
        meta={
          user && (
            <>
              <span className="text-text-primary">{user.username}</span>
              {user.isAdmin && <AdminBadge />}
            </>
          )
        }
        tabs={{
          label: "個人設定のタブ",
          items: [
            { to: "/account/password", label: "パスワード" },
            { to: "/account/api-tokens", label: "APIトークン" },
          ],
        }}
      />
      <Outlet />
    </div>
  );
};
