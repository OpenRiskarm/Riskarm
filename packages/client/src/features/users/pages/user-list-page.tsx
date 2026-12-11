import { type UserResponse, userSortKeys } from "@riskarm/shared";
import { KeyRound, ShieldMinus, ShieldPlus } from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { Link } from "react-router";
import { ActionIcons } from "../../../shared/components/action-icons";
import { AdminBadge } from "../../../shared/components/badge";
import { ButtonLink } from "../../../shared/components/button";
import { useConfirm } from "../../../shared/components/confirm-dialog";
import {
  createDataColumnHelper,
  DataTable,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { PageHeader } from "../../../shared/components/page-header";
import { PageIcons } from "../../../shared/components/page-icons";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { fillColumnClass, linkClass } from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useAuth } from "../../auth/auth-context";
import { useDeleteUserMutation, useUpdateUserRoleMutation, useUsersQuery } from "../use-users";

const helper = createDataColumnHelper<UserResponse>();

const UserRowActions: React.FC<{ user: UserResponse; isSelf: boolean }> = ({ user, isSelf }) => {
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteUserMutation();
  const confirm = useConfirm();
  const roleMutation = useUpdateUserRoleMutation();
  const role = user.isAdmin
    ? { label: "管理者から外す", icon: ShieldMinus, question: "管理者から外して" }
    : { label: "管理者にする", icon: ShieldPlus, question: "管理者にして" };

  // 管理者にすると、取り消すまでの間にその権限で操作できてしまう。元に戻す操作では防げないので、変更の前に確認する
  const changeRole = async () => {
    const confirmed = await confirm({
      title: `ユーザー「${user.username}」を${role.question}もよろしいですか？`,
      confirmLabel: role.label,
    });
    if (confirmed) roleMutation.mutate(user);
  };

  return (
    <RowActionsMenu
      label={`ユーザー ${user.username} の操作`}
      items={[
        {
          label: "担当診断項目",
          icon: PageIcons.assignedTestItems,
          to: `/users/${user.id}/test-items`,
        },
        { label: "レビュー待ち", icon: PageIcons.reviews, to: `/users/${user.id}/reviews` },
        {
          label: "APIトークン",
          icon: KeyRound,
          to: isSelf ? "/account/api-tokens" : `/users/${user.id}/api-tokens`,
        },
        // 自分の権限の変更と削除はサーバーが受け付けない
        ...(isSelf
          ? []
          : [
              {
                label: role.label,
                icon: role.icon,
                pending: roleMutation.isPending,
                onSelect: changeRole,
              },
              deleteAction({
                title: `ユーザー「${user.username}」を削除してもよろしいですか？`,
                // ユーザーは削除すると元に戻せないので、名前の入力を求める
                typeToConfirm: user.username,
                irreversible: true,
                pending: deleteMutation.isPending,
                onConfirm: () => deleteMutation.mutate({ id: user.id, username: user.username }),
              }),
            ]),
      ]}
    />
  );
};

const FILTER_KEYS = ["username", "isAdmin"] as const;
const ADMIN_OPTIONS = [
  { value: "true", label: "管理者" },
  { value: "false", label: "一般" },
];

export const UserListPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const currentUserId = currentUser?.id;
  const list = useListParams(userSortKeys, { sort: "username", order: "asc" }, FILTER_KEYS);
  const query = useUsersQuery(list.params);

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor("username", {
          id: "username",
          header: "ユーザー名",
          meta: wideTextColumnMeta,
          cell: ({ row: { original: u } }) => (
            <>
              <Link to={`/users/${u.id}/findings`} className={linkClass}>
                {u.username}
              </Link>
              {u.id === currentUserId && <span className="ml-2 text-text-secondary">(自分)</span>}
            </>
          ),
        }),
        helper.accessor("isAdmin", {
          id: "isAdmin",
          header: "管理者",
          meta: { className: shortColumnClass },
          sortDescFirst: true,
          cell: ({ getValue }) => getValue() && <AdminBadge />,
        }),
        helper.display({
          id: "actions",
          header: "操作",
          enableSorting: false,
          meta: rowActionsColumnMeta,
          cell: ({ row: { original: u } }) => (
            <UserRowActions user={u} isSelf={u.id === currentUserId} />
          ),
        }),
      ]),
    [currentUserId],
  );

  return (
    <div className={fillColumnClass}>
      <PageHeader title="ユーザー" />

      <DataTable
        label="ユーザー一覧"
        actions={
          <ButtonLink to="/users/create" variant="primary" icon={ActionIcons.create} size="sm">
            ユーザーを追加
          </ButtonLink>
        }
        columns={columns}
        query={query}
        list={list}
        getRowId={(u) => String(u.id)}
        emptyMessage="ユーザーはまだいません。"
        errorTitle="ユーザー情報の取得に失敗しました"
        columnFilters={{
          username: { kind: "text", label: "ユーザー名", ...list.filter("username") },
          isAdmin: {
            kind: "select",
            label: "管理者",
            options: ADMIN_OPTIONS,
            ...list.filter("isAdmin"),
          },
        }}
      />
    </div>
  );
};
