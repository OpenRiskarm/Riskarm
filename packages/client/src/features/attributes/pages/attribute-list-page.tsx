import { zodResolver } from "@hookform/resolvers/zod";
import {
  ATTRIBUTE_NAME_DUPLICATED,
  type AttributeInput,
  type AttributeResponse,
  type AttributeUsage,
  attributeInputSchema,
} from "@riskarm/shared";
import type { LucideIcon } from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import type React from "react";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { ApiError } from "../../../shared/api/client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { BulkDeleteBar } from "../../../shared/components/bulk-delete-bar";
import { Button, type ButtonStyleOptions } from "../../../shared/components/button";
import {
  createDataColumnHelper,
  DataTable,
  rowActionsColumnMeta,
} from "../../../shared/components/data-table";
import { ErrorState } from "../../../shared/components/error-state";
import { FieldMessages, TextField } from "../../../shared/components/field";
import { useLiveStatus } from "../../../shared/components/live-status";
import { PageHeader } from "../../../shared/components/page-header";
import { RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { fillColumnClass, linkClass } from "../../../shared/components/styles";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { localPage, useLocalListParams } from "../../../shared/hooks/use-list-params";
import { useListSelection } from "../../../shared/hooks/use-list-selection";
import { includesText } from "../../../shared/utils/includes-text";
import {
  useAttributesQuery,
  useAttributeUsageQuery,
  useBulkDeleteAttributesMutation,
  useCreateAttributeMutation,
  useDeleteAttributeMutation,
  useUpdateAttributeMutation,
} from "../use-attributes";

const NEW_ATTRIBUTE_INPUT_ID = "new-attribute-name";
const renameInputId = (id: number) => `attribute-rename-${id}`;

/** 行の「…」のボタン。行が無ければ null */
const actionsButtonOf = (id: number) =>
  document.querySelector<HTMLElement>(`[data-attribute-actions="${id}"] button`);

/** 行が消えた後のフォーカスの移動先。隣の行の「…」、無ければ新しい属性の入力欄 */
const focusNeighbor = (neighborId: number | undefined) =>
  (
    (neighborId === undefined ? null : actionsButtonOf(neighborId)) ??
    document.getElementById(NEW_ATTRIBUTE_INPUT_ID)
  )?.focus();

const NO_USAGE = { perspectives: 0, templates: 0, domains: 0 };

interface AttributeNameFormProps {
  /** 欄の左に置くラベル。省略すると ariaLabel で名前を付ける */
  label?: string;
  className?: string;
  id?: string;
  ariaLabel?: string;
  defaultName?: string;
  submitLabel: string;
  submitIcon: LucideIcon;
  /** 省略すると secondary。画面の主な操作（属性の追加）だけ primary にする */
  submitVariant?: ButtonStyleOptions["variant"];
  pending: boolean;
  /** 保存に成功したら resolve する。重複名（409）は欄のエラーにする */
  save: (input: AttributeInput) => Promise<unknown>;
  onSaved?: () => void;
  onCancel?: () => void;
}

/** 属性の追加（ツールバー）と名前の変更（表のセル）に使う 1 行のフォーム。部品は h-8 にそろえる */
const AttributeNameForm: React.FC<AttributeNameFormProps> = ({
  label,
  className,
  id,
  ariaLabel,
  defaultName = "",
  submitLabel,
  submitIcon,
  submitVariant,
  pending,
  save,
  onSaved,
  onCancel,
}) => {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<AttributeInput>({
    resolver: zodResolver(attributeInputSchema),
    mode: "onTouched",
    defaultValues: { name: defaultName },
  });
  const errorId = useId();
  const error = errors.name?.message;

  const onSubmit = async (input: AttributeInput) => {
    try {
      await save(input);
      reset({ name: "" });
      onSaved?.();
    } catch (error) {
      // 重複名は欄のエラーだけで示す（mutation の meta で通知を止めている）。それ以外の通知と記録は MutationCache が行う
      if (error instanceof ApiError && error.status === 409) {
        setError("name", { message: ATTRIBUTE_NAME_DUPLICATED }, { shouldFocus: true });
      }
    }
  };

  return (
    <form
      className={className}
      onSubmit={handleSubmit(onSubmit)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onCancel) {
          event.preventDefault();
          onCancel();
        }
      }}
      noValidate
    >
      {/* エラー文を下の行に置き、部品の行の高さを保つ */}
      <div className="flex items-center gap-2">
        <TextField
          compact
          className="min-w-0 flex-1"
          inputClassName="w-full"
          id={id}
          label={label}
          aria-label={ariaLabel}
          required={label !== undefined}
          autoComplete="off"
          maxLength={50}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...register("name")}
        />
        <Button type="submit" variant={submitVariant} size="sm" icon={submitIcon} pending={pending}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" size="sm" outline icon={ActionIcons.close} onClick={onCancel}>
            キャンセル
          </Button>
        )}
      </div>
      <FieldMessages error={error} errorId={errorId} />
    </form>
  );
};

/** 件数。0 件でなければ、その属性を条件にした一覧へのリンクにする */
const UsageCount: React.FC<{ count: number | undefined; to?: string; label: string }> = ({
  count,
  to,
  label,
}) => {
  if (count === undefined) return "-";
  if (count === 0 || !to) return count;
  return (
    <Link to={to} className={linkClass} aria-label={`${label} ${count} 件`}>
      {count}
    </Link>
  );
};

interface AttributeActionsProps {
  attribute: AttributeResponse;
  /** 取得前や取得に失敗したときは undefined */
  usage: AttributeUsage[number] | undefined;
  /** 削除した後にフォーカスを移す行。無ければ新しい属性の入力欄へ移す */
  neighborId: number | undefined;
  onRename: () => void;
}

const AttributeActions: React.FC<AttributeActionsProps> = ({
  attribute,
  usage,
  neighborId,
  onRename,
}) => {
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteAttributeMutation();
  const renameRequested = useRef(false);

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(attribute);
    } catch {
      // 通知とログは MutationCache が出す。行は残るので、フォーカスはそのまま
      return;
    }
    // 行ごと「…」のボタンが消えるので、待つ間にユーザーが別の場所へ移っていなければ隣の行へ移す
    const active = document.activeElement;
    if (active === null || active === document.body || active === actionsButtonOf(attribute.id)) {
      focusNeighbor(neighborId);
    }
  };

  return (
    <span data-attribute-actions={attribute.id}>
      <RowActionsMenu
        label={`属性「${attribute.name}」の操作`}
        // 名前の変更を選んだら、閉じた後に「…」へ戻さず、出した入力欄へ移す
        onCloseAutoFocus={(event) => {
          if (!renameRequested.current) return;
          renameRequested.current = false;
          event.preventDefault();
          document.getElementById(renameInputId(attribute.id))?.focus();
        }}
        items={[
          {
            label: "名前を変更",
            icon: ActionIcons.edit,
            onSelect: () => {
              renameRequested.current = true;
              onRename();
            },
          },
          deleteAction({
            title: `属性「${attribute.name}」を削除してもよろしいですか？`,
            irreversible: true,
            body: usage
              ? `診断観点 ${usage.perspectives} 件、テンプレート ${usage.templates} 件、ドメイン ${usage.domains} 件から外れます。`
              : "この属性は診断観点・テンプレート・ドメインから外れます。",
            pending: deleteMutation.isPending,
            onConfirm: handleDelete,
          }),
        ]}
      />
    </span>
  );
};

const RenameForm: React.FC<{ attribute: AttributeResponse; onDone: () => void }> = ({
  attribute,
  onDone,
}) => {
  const updateMutation = useUpdateAttributeMutation();
  return (
    <AttributeNameForm
      // 名前の文字と同じ行の高さに収め、変更の間も行の高さを保つ
      className="-my-1"
      id={renameInputId(attribute.id)}
      ariaLabel={`属性「${attribute.name}」の新しい名前`}
      defaultName={attribute.name}
      submitLabel="保存"
      submitIcon={ActionIcons.save}
      pending={updateMutation.isPending}
      save={(input) => updateMutation.mutateAsync({ id: attribute.id, input })}
      onSaved={onDone}
      onCancel={onDone}
    />
  );
};

const NO_ATTRIBUTES: AttributeResponse[] = [];
// 名前の変更のフォームを出しても列の幅が変わらないよう、件数の列の幅を固定し、残りを名前の列にする
const usageColumnMeta = { className: "w-28 text-right tabular-nums" };

/**
 * 行の表示に要る画面の状態。TanStack Table は列の定義が変わるとセルを作り直してフォーカスを失うので、
 * 列の定義は固定し、変わる値はこの context で渡す
 */
interface AttributeTableState {
  editingId: number | null;
  usage: AttributeUsage | undefined;
  /** 表示中のページの行。行が消えた後にフォーカスを移す隣の行を決める */
  pageItems: readonly AttributeResponse[];
  startEditing: (id: number) => void;
  finishEditing: () => void;
}

const AttributeTableContext = createContext<AttributeTableState | null>(null);

const useAttributeTable = () => {
  const state = useContext(AttributeTableContext);
  if (!state) throw new Error("AttributeTableContext の内側で使ってください");
  return state;
};

const usageOf = (usage: AttributeUsage | undefined, id: number) => usage && (usage[id] ?? NO_USAGE);

const NameCell: React.FC<{ attribute: AttributeResponse }> = ({ attribute }) => {
  const { editingId, finishEditing } = useAttributeTable();
  return attribute.id === editingId ? (
    <RenameForm attribute={attribute} onDone={finishEditing} />
  ) : (
    attribute.name
  );
};

const UsageCell: React.FC<{
  attribute: AttributeResponse;
  kind: keyof AttributeUsage[number];
  noun: string;
  to?: string;
}> = ({ attribute, kind, noun, to }) => {
  const { usage } = useAttributeTable();
  return (
    <UsageCount
      count={usageOf(usage, attribute.id)?.[kind]}
      to={to}
      label={`属性「${attribute.name}」の${noun}`}
    />
  );
};

const neighborIdOf = (items: readonly AttributeResponse[], id: number) => {
  const index = items.findIndex((item) => item.id === id);
  return (items[index + 1] ?? items[index - 1])?.id;
};

const ActionsCell: React.FC<{ attribute: AttributeResponse }> = ({ attribute }) => {
  const { usage, pageItems, startEditing } = useAttributeTable();
  return (
    <AttributeActions
      attribute={attribute}
      usage={usageOf(usage, attribute.id)}
      neighborId={neighborIdOf(pageItems, attribute.id)}
      onRename={() => startEditing(attribute.id)}
    />
  );
};

const helper = createDataColumnHelper<AttributeResponse>();

const columns = helper.columns([
  helper.accessor("name", {
    header: "名前",
    enableSorting: false,
    cell: ({ row }) => <NameCell attribute={row.original} />,
  }),
  helper.display({
    id: "perspectives",
    header: "診断観点",
    meta: usageColumnMeta,
    cell: ({ row }) => (
      <UsageCell
        attribute={row.original}
        kind="perspectives"
        noun="診断観点"
        to={`/perspectives?attributeId=${row.original.id}`}
      />
    ),
  }),
  helper.display({
    id: "templates",
    header: "テンプレート",
    meta: usageColumnMeta,
    cell: ({ row }) => (
      <UsageCell
        attribute={row.original}
        kind="templates"
        noun="テンプレート"
        to={`/templates?attributeId=${row.original.id}`}
      />
    ),
  }),
  helper.display({
    id: "domains",
    header: "ドメイン",
    meta: usageColumnMeta,
    cell: ({ row }) => <UsageCell attribute={row.original} kind="domains" noun="ドメイン" />,
  }),
  helper.display({
    id: "actions",
    header: "操作",
    meta: rowActionsColumnMeta,
    cell: ({ row }) => <ActionsCell attribute={row.original} />,
  }),
]);

/** 診断観点・テンプレート・ドメインに付ける属性の一覧・追加・名前の変更・削除（管理者のみ） */
export const AttributeListPage: React.FC = () => {
  const query = useAttributesQuery();
  const createMutation = useCreateAttributeMutation();
  // 使用数を取得できなくても、属性の一覧と操作は使えるようにする（件数は「-」）
  const usage = useAttributeUsageQuery();
  // 属性は全件をまとめて読むので、検索も画面で行う
  const [name, setName] = useQueryState("name", parseAsString.withDefault(""));
  const list = useLocalListParams();
  const [editingId, setEditingId] = useState<number | null>(null);
  // 名前の変更を終えた行と、その行が検索の条件から外れたときにフォーカスを移す隣の行
  const renamed = useRef<{ id: number; neighborId: number | undefined } | null>(null);

  const attributes = query.data ?? NO_ATTRIBUTES;
  const shown = useMemo(
    () => attributes.filter((attribute) => includesText(attribute.name, name)),
    [attributes, name],
  );

  // 名前の変更を終えたら、その行の「…」へフォーカスを戻す。新しい名前が検索の条件に合わず行が消えたら隣の行へ移す。
  // 保存は一覧の取り直しを待ってから終えるので、この時点の表は新しい名前で並んでいる
  useEffect(() => {
    const done = renamed.current;
    if (editingId !== null || done === null) return;
    renamed.current = null;
    const button = actionsButtonOf(done.id);
    if (button) button.focus();
    else focusNeighbor(done.neighborId);
  }, [editingId]);

  const page = localPage(shown, list.params);
  const { announce, region: liveStatus } = useLiveStatus();
  const selection = useListSelection({
    key: JSON.stringify([list.params, name]),
    items: page.data.items,
    getId: (attribute) => attribute.id,
    panelOpen: false,
    announce,
  });
  const selectedIds = selection.selectedItems.map((attribute) => attribute.id);
  const bulkDelete = useBulkDeleteAttributesMutation();
  const tableState: AttributeTableState = {
    editingId,
    usage: usage.data,
    pageItems: page.data.items,
    startEditing: (id) => {
      renamed.current = { id, neighborId: neighborIdOf(page.data.items, id) };
      setEditingId(id);
    },
    finishEditing: () => setEditingId(null),
  };

  return (
    <div className={fillColumnClass}>
      <PageHeader title="属性" />
      <div className={`gap-4 ${fillColumnClass}`}>
        {usage.error && (
          <ErrorState
            error={usage.error}
            title="属性の使用数を取得できませんでした"
            onRetry={() => usage.refetch()}
          />
        )}
        <AttributeTableContext.Provider value={tableState}>
          <DataTable
            label="属性一覧"
            columns={columns}
            query={{
              ...page,
              // 取り直しに失敗しても、取得済みの一覧は残す
              error: query.data ? null : query.error,
              isPending: query.isPending,
              isFetching: query.isFetching,
              refetch: query.refetch,
            }}
            list={list}
            toolbarEnd={
              <AttributeNameForm
                label="新しい属性"
                className="w-96"
                id={NEW_ATTRIBUTE_INPUT_ID}
                submitLabel="属性を追加"
                submitIcon={ActionIcons.create}
                submitVariant="primary"
                pending={createMutation.isPending}
                save={(input) => createMutation.mutateAsync(input)}
              />
            }
            getRowId={(attribute) => String(attribute.id)}
            getRowLabel={(attribute) => attribute.name}
            rowSelection={selection.rowSelection}
            onRowSelectionChange={selection.setRowSelection}
            toolbarStart={
              <BulkDeleteBar
                noun="属性"
                body={selectedUsageText(selectedIds, usage.data)}
                selected={selection.selectedItems.map(({ id, name }) => ({ id, name }))}
                total={query.data ? page.data.total : undefined}
                loading={query.isPending}
                pending={bulkDelete.isPending}
                remove={bulkDelete.mutateAsync}
                onClear={selection.clearSelection}
                onApplied={selection.clearSelectionIfUnchanged}
              />
            }
            emptyMessage="属性はまだありません。"
            errorTitle="属性を取得できませんでした"
            columnFilters={{
              name: {
                kind: "text",
                label: "名前",
                value: name,
                onChange: (value) => {
                  setName(value || null);
                  list.setPage(1);
                },
              },
            }}
          />
        </AttributeTableContext.Provider>
      </div>
      {liveStatus}
    </div>
  );
};

/** 一括削除の確認の本文。選んだ属性を外す診断観点・テンプレート・ドメインの件数を合計して示す */
function selectedUsageText(ids: readonly number[], usage: AttributeUsage | undefined): string {
  if (!usage) return "選択した属性は診断観点・テンプレート・ドメインから外れます。";
  const total = { perspectives: 0, templates: 0, domains: 0 };
  for (const id of ids) {
    for (const kind of Object.keys(total) as (keyof typeof total)[]) {
      total[kind] += usage[id]?.[kind] ?? 0;
    }
  }
  return `診断観点 ${total.perspectives} 件、テンプレート ${total.templates} 件、ドメイン ${total.domains} 件から外れます。`;
}
