import { zodResolver } from "@hookform/resolvers/zod";
import {
  API_TOKEN_EXPIRY_DAYS,
  type ApiTokenResponse,
  type CreateApiTokenInput,
  type CreateApiTokenResponse,
  createApiTokenSchema,
} from "@riskarm/shared";
import { parseAsString, useQueryState } from "nuqs";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";
import { ActionIcons } from "../../../shared/components/action-icons";
import { AnimatedSlot } from "../../../shared/components/animated-slot";
import { AdminBadge, ReadOnlyBadge } from "../../../shared/components/badge";
import { Button, IconButton } from "../../../shared/components/button";
import { CopyButton } from "../../../shared/components/copy-button";
import {
  createDataColumnHelper,
  DataTable,
  isOutOfRangePage,
  rowActionsColumnMeta,
  shortColumnClass,
  wideTextColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { ErrorState } from "../../../shared/components/error-state";
import { CheckboxField, TextField } from "../../../shared/components/field";
import { FormFooter } from "../../../shared/components/form-section";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { SectionContent, SectionHeading } from "../../../shared/components/section-heading";
import { radioClass, sectionTitleClass, warningBoxClass } from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useLeaveConfirm } from "../../../shared/hooks/use-leave-confirm";
import { localPage, useLocalListParams } from "../../../shared/hooks/use-list-params";
import { includesText } from "../../../shared/utils/includes-text";
import { useAuth } from "../../auth/auth-context";
import { IS_DEMO } from "../../demo/is-demo";
import type { ApiTokenOwner } from "../api";
import {
  useApiTokensQuery,
  useCreateApiTokenMutation,
  useDeleteApiTokenMutation,
} from "../use-api-tokens";

type CreateApiTokenData = z.output<typeof createApiTokenSchema>;

const EXPIRY_OPTIONS = API_TOKEN_EXPIRY_DAYS.map((days) => ({
  value: String(days),
  label: `${days}日`,
}));

const CopyableValue: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-end gap-2">
    <div className="min-w-0 flex-1">
      <TextField
        label={label}
        value={value}
        readOnly
        inputClassName="font-mono"
        onFocus={(e) => e.target.select()}
      />
    </div>
    <CopyButton value={value} label={`${label}をコピー`} />
  </div>
);

const CreatedTokenPanel: React.FC<{
  token: CreateApiTokenResponse;
  owner: ApiTokenOwner;
  onClose: () => void;
}> = ({ token, owner, onClose }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 一度しか表示しないので、作成した直後に読み上げられるよう見出しへフォーカスを移す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 作成するたびに移す
  useEffect(() => headingRef.current?.focus(), [token]);

  return (
    <section
      aria-labelledby="created-token-title"
      className={`flex flex-col gap-4 ${warningBoxClass}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <SectionHeading
            id="created-token-title"
            ref={headingRef}
            tabIndex={-1}
            aria-describedby="created-token-note"
            className={`${sectionTitleClass} focus:outline-hidden`}
          >
            APIトークン「{token.name}」を作成しました
          </SectionHeading>
          <p id="created-token-note" className="mt-1 text-sm text-warning-text">
            {IS_DEMO
              ? "このトークンは再表示できません。デモのサーバーはこのブラウザの中で動くので、CLI からは接続できません。"
              : owner === "self"
                ? "このトークンは再表示できません。CLI（riskarm）の設定に登録してから閉じてください。"
                : "このトークンは再表示できません。ユーザーに渡してから閉じてください。"}
          </p>
        </div>
        <IconButton icon={ActionIcons.close} label="閉じる" onClick={onClose} />
      </div>
      <CopyableValue label="トークン" value={token.token} />
      {!IS_DEMO && <CopyableValue label="接続先URL" value={window.location.origin} />}
    </section>
  );
};

const CreateTokenForm: React.FC<{
  owner: ApiTokenOwner;
  created: CreateApiTokenResponse | null;
  setCreated: (token: CreateApiTokenResponse | null) => void;
}> = ({ owner, created, setCreated }) => {
  const createMutation = useCreateApiTokenMutation(owner);
  // 管理者の権限は、管理者が自分のトークンを作るときだけ付けられる
  const { user } = useAuth();
  const canGrantAdmin = owner === "self" && user?.isAdmin === true;
  const {
    register,
    control,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors },
  } = useForm<CreateApiTokenInput, unknown, CreateApiTokenData>({
    resolver: zodResolver(createApiTokenSchema),
    defaultValues: { name: "", expiresInDays: 90, readOnly: false, admin: false },
  });

  const onSubmit = (data: CreateApiTokenData) =>
    createMutation.mutate(data, {
      onSuccess: (response) => {
        reset();
        setCreated(response);
        // 平文を mutation の状態に残さない
        createMutation.reset();
      },
    });

  const closeCreated = () => {
    setCreated(null);
    setFocus("name");
  };

  return (
    <section aria-labelledby="create-token-title" className="flex flex-col gap-4">
      <SectionHeading id="create-token-title" className={sectionTitleClass}>
        トークンの作成
      </SectionHeading>
      <AnimatedSlot parentGap={4} side="bottom">
        {created && (
          <SectionContent>
            <CreatedTokenPanel token={created} owner={owner} onClose={closeCreated} />
          </SectionContent>
        )}
      </AnimatedSlot>
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <TextField
          label="名前"
          required
          placeholder="例: 作業用PCのCLI"
          error={errors.name?.message}
          {...register("name")}
        />
        <Controller
          control={control}
          name="expiresInDays"
          render={({ field }) => (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-text-primary">有効期限</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {EXPIRY_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm text-text-primary"
                  >
                    <input
                      type="radio"
                      name={field.name}
                      value={option.value}
                      checked={String(field.value) === option.value}
                      onChange={() => field.onChange(Number(option.value))}
                      onBlur={field.onBlur}
                      className={radioClass}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        />
        <CheckboxField
          label="読み取り専用にする"
          description="データの変更ができないトークンになります。管理者の権限を付けても変更はできません。診断用アカウントのパスワードを含むすべてのデータを読めます。"
          {...register("readOnly")}
        />
        {canGrantAdmin && (
          <CheckboxField
            label="管理者の権限を付ける"
            description="担当していない Finding の編集と、Finding やドメインなどの削除ができるトークンになります。ユーザーの管理とシステム設定には使えません。"
            {...register("admin")}
          />
        )}
        <FormFooter sticky={false}>
          <Button
            type="submit"
            variant="primary"
            icon={ActionIcons.create}
            pending={createMutation.isPending}
          >
            トークンを作成
          </Button>
        </FormFooter>
      </form>
    </section>
  );
};

const TokenActions: React.FC<{
  token: ApiTokenResponse;
  owner: ApiTokenOwner;
  onDeleted: (id: number) => void;
}> = ({ token, owner, onDeleted }) => {
  const deleteMutation = useDeleteApiTokenMutation(owner);
  const deleteAction = useConfirmDeleteAction();
  return (
    // 削除した後のフォーカスの移り先を探す目印。メニューのボタンを包む
    <span data-delete-token className="contents">
      <RowActionsMenu
        label={`APIトークン「${token.name}」の操作`}
        items={[
          deleteAction({
            title: `APIトークン「${token.name}」を削除してもよろしいですか？`,
            body: "このトークンを設定した CLI（riskarm）は接続できなくなります。",
            irreversible: true,
            pending: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutate(token, { onSuccess: () => onDeleted(token.id) }),
          }),
        ]}
      />
    </span>
  );
};

const NO_TOKENS: ApiTokenResponse[] = [];
const helper = createDataColumnHelper<ApiTokenResponse>();

const dataColumns = [
  helper.accessor("name", {
    header: "名前",
    enableSorting: false,
    meta: wideTextColumnMeta,
    cell: ({ row: { original: token } }) => (
      <span className="inline-flex items-center gap-2">
        {token.name}
        {token.readOnly && <ReadOnlyBadge />}
        {token.admin && <AdminBadge />}
      </span>
    ),
  }),
  helper.accessor("createdAt", {
    header: "作成日時",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => <DateTimeText value={getValue()} />,
  }),
  helper.accessor("expiresAt", {
    header: "有効期限",
    enableSorting: false,
    meta: { className: shortColumnClass },
    cell: ({ getValue }) => (
      <>
        <DateTimeText value={getValue()} />
        {Date.parse(getValue()) <= Date.now() && (
          <span className="ml-2 text-warning-text">期限切れ</span>
        )}
      </>
    ),
  }),
];

/**
 * API トークンの作成フォームと作成済みの一覧。
 * owner が "self" なら自分のトークン、ユーザーの ID なら管理者がそのユーザーのトークンを扱う
 *
 * @example
 * <ApiTokenManager owner="self" />
 * <ApiTokenManager owner={userId} />
 */
export const ApiTokenManager: React.FC<{ owner: ApiTokenOwner }> = ({ owner }) => {
  const { data, isPending, isFetching, error, refetch } = useApiTokensQuery(owner);
  const tokens = data ?? NO_TOKENS;
  const list = useLocalListParams();
  const [name, setName] = useQueryState("name", parseAsString.withDefault(""));
  const page = localPage(
    tokens.filter((token) => includesText(token.name, name)),
    list.params,
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  // 平文は作成時の応答にしかないので、画面を離れると表示できなくなる
  const [created, setCreated] = useState<CreateApiTokenResponse | null>(null);
  useLeaveConfirm(
    created !== null,
    "表示中のトークンの値を破棄してもよろしいですか？",
    "この値は再び表示できません。",
  );
  // 削除した行のボタンは消えるので、同じ位置の行（無ければ見出し）へフォーカスを移す
  const focusIndexAfterDelete = useRef<number | null>(null);

  const columns = useMemo(
    () => [
      ...dataColumns,
      helper.display({
        id: "actions",
        header: "操作",
        enableSorting: false,
        meta: rowActionsColumnMeta,
        cell: ({ row }) => (
          <TokenActions
            token={row.original}
            owner={owner}
            onDeleted={(id) => {
              focusIndexAfterDelete.current = row.index;
              // 削除したトークンの平文を表示し続けない
              // 削除の応答を待つ間に別のトークンを作成していることがあるので、現在の値と比べる
              setCreated((current) => (current?.id === id ? null : current));
            }}
          />
        ),
      }),
    ],
    [owner],
  );

  const outOfRange = isOutOfRangePage(page.data);
  // 削除に成功すると一覧のキャッシュから行がすぐに消える。その描画の直後に移す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 一覧やページが変わって描画した直後に実行したい
  useEffect(() => {
    const index = focusIndexAfterDelete.current;
    if (index === null) return;
    // ページの最後の 1 行を削除すると、DataTable が前のページへ移すまで行が無い。移った先の最後の行へ移す
    if (outOfRange) {
      focusIndexAfterDelete.current = Number.POSITIVE_INFINITY;
      return;
    }
    focusIndexAfterDelete.current = null;
    // 削除した行のボタンが消えるとフォーカスは body に移る。
    // それ以外なら、応答を待つ間にユーザーが別の場所へ移っているので、その位置を保つ
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const buttons = tableRef.current?.querySelectorAll<HTMLButtonElement>(
      "[data-delete-token] button",
    );
    const target = buttons?.[Math.min(index, buttons.length - 1)];
    (target ?? headingRef.current)?.focus();
  }, [data, outOfRange]);

  // 表は 3 列と操作だけなので、作成フォームと同じ幅にそろえる
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <CreateTokenForm owner={owner} created={created} setCreated={setCreated} />

      <section aria-labelledby="issued-tokens-title" className="flex flex-col gap-2">
        <SectionHeading
          id="issued-tokens-title"
          ref={headingRef}
          tabIndex={-1}
          className={`${sectionTitleClass} focus:outline-hidden`}
        >
          作成済みのトークン
        </SectionHeading>
        {/* 取り直しに失敗しても、取得済みの一覧は残す。一覧が無いときは表がエラーを示す */}
        {data && error && (
          <ErrorState
            error={error}
            title="APIトークンを取得できませんでした"
            onRetry={() => refetch()}
          />
        )}
        <div ref={tableRef}>
          <DataTable
            label="作成済みのトークン"
            columns={columns}
            query={{ ...page, error: data ? null : error, isPending, isFetching, refetch }}
            list={list}
            getRowId={(token) => String(token.id)}
            columnFilters={{
              name: {
                kind: "text",
                label: "名前",
                value: name,
                onChange: (value) => {
                  void setName(value || null);
                  list.setPage(1);
                },
              },
            }}
            emptyMessage="APIトークンはまだありません。"
            errorTitle="APIトークンを取得できませんでした"
            // 作成フォームの下に続く一覧なので、画面の高さに収めない
            fillScreen={false}
          />
        </div>
      </section>
    </div>
  );
};
