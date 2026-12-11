import { zodResolver } from "@hookform/resolvers/zod";
import { roleNameSchema } from "@riskarm/shared";
import { ArrowLeft, ArrowRight, Ellipsis, type LucideIcon } from "lucide-react";
import type React from "react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError } from "../../../shared/api/client";
import { describeError } from "../../../shared/api/query-client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { TextField } from "../../../shared/components/field";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../../../shared/components/menu";
import {
  DialogCancelButton,
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "../../../shared/components/modal-dialog";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import type { AuthzRole } from "../api";
import {
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useRenameRoleMutation,
  useReorderRolesMutation,
  useRestoreRoleMutation,
} from "../use-authz";

const roleFormSchema = z.object({ name: roleNameSchema });
type RoleFormInput = z.input<typeof roleFormSchema>;
type RoleFormData = z.output<typeof roleFormSchema>;

const roleMenuOf = (roleId: number) =>
  document.querySelector<HTMLElement>(`[data-role-menu="${roleId}"]`);

/**
 * 次に描画したときにフォーカスする、列見出しのメニューのボタン。
 * 列の追加や並べ替えは表の更新を待って描画されるので、描画した RoleHeaderMenu がフォーカスする。
 * index を持つときは、列がその位置へ動いてから移す（動く前に移すと、列の移動でフォーカスが外れる）
 */
let pendingMenuFocus: { roleId: number; index?: number } | null = null;

const cancelPendingMenuFocus = () => {
  pendingMenuFocus = null;
};

/** 予約する。ユーザーが先に別の操作を始めたら、後からフォーカスを移さないよう取り消す */
function reserveMenuFocus(roleId: number, index?: number): void {
  pendingMenuFocus = { roleId, index };
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, cancelPendingMenuFocus, { capture: true, once: true });
  }
}

function focusPendingMenu(roleId: number, index?: number): void {
  const pending = pendingMenuFocus;
  if (pending?.roleId !== roleId) return;
  if (pending.index !== undefined && index !== undefined && pending.index !== index) return;
  const button = roleMenuOf(roleId);
  if (!button) return;
  button.focus();
  if (document.activeElement === button) pendingMenuFocus = null;
}

/**
 * メニューから開いたダイアログを閉じた後や、列が動いた後に、列見出しのメニューのボタンへフォーカスを戻す。
 * メニューが閉じるときの戻し先（開いたときの項目）は消えていて、列の移動でもフォーカスが外れるため。
 * 列が描画し直されないとき（確認ダイアログの取り消しなど）は、次のフレームで移す
 */
function focusRoleMenu(roleId: number, index?: number): void {
  reserveMenuFocus(roleId, index);
  if (index === undefined) requestAnimationFrame(() => focusPendingMenu(roleId));
}

/**
 * 最後のロールを削除した後に、「ロールを追加」へフォーカスを移す。
 * 表の更新を描画する前に削除の後処理が走ると、移した先のボタンや元の列が描き直しで消えるため、
 * 描画のたびに AuthzMatrix が focusPendingAddRole を呼び、フォーカスが外れた後に移す
 */
let pendingAddRoleFocus = false;

const cancelPendingAddRoleFocus = () => {
  pendingAddRoleFocus = false;
};

function reserveAddRoleFocus(): void {
  pendingAddRoleFocus = true;
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, cancelPendingAddRoleFocus, { capture: true, once: true });
  }
}

export function focusPendingAddRole(button: HTMLElement | null): void {
  if (!pendingAddRoleFocus || !button) return;
  focusIfLost(button);
  if (document.activeElement === button) pendingAddRoleFocus = false;
}

/** 処理を待つ間にユーザーが別の場所へ移っていなければ（フォーカスが消えた列の中にあったとき）、移す */
function focusIfLost(target: HTMLElement | null | undefined): void {
  const active = document.activeElement;
  if (active === null || active === document.body) target?.focus();
}

interface RoleNameDialogProps {
  title: string;
  icon: LucideIcon;
  submitLabel: string;
  submitIcon: LucideIcon;
  initialName?: string;
  pending: boolean;
  /** 保存できたら閉じる。名前の重複（409）は入力欄に表示する */
  onSubmit: (name: string) => Promise<unknown>;
  onClose: () => void;
  /** 閉じた後にフォーカスを移す要素。省略すると開く前にフォーカスがあった要素 */
  returnFocusTo?: () => HTMLElement | null;
}

/** ロールの追加と名前の変更で共通の、名前を入力するダイアログ */
const RoleNameDialog: React.FC<RoleNameDialogProps> = ({
  title,
  icon,
  submitLabel,
  submitIcon,
  initialName = "",
  pending,
  onSubmit,
  onClose,
  returnFocusTo,
}) => {
  const titleId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RoleFormInput, unknown, RoleFormData>({
    resolver: zodResolver(roleFormSchema),
    mode: "onTouched",
    defaultValues: { name: initialName },
  });

  const submit = handleSubmit(async ({ name }) => {
    try {
      await onSubmit(name);
      onClose();
    } catch (error) {
      // 重複は名前を直せば解決するので入力欄に出す。それ以外の通知とログは MutationCache が出す
      if (error instanceof ApiError && error.status === 409) {
        setError("name", { message: describeError(error) }, { shouldFocus: true });
      }
    }
  });

  return (
    <ModalDialog
      aria-labelledby={titleId}
      onDismiss={onClose}
      preventDismiss={pending}
      returnFocusTo={returnFocusTo}
    >
      <form noValidate onSubmit={submit}>
        <DialogHeader id={titleId} icon={icon}>
          {title}
        </DialogHeader>
        <div className={dialogBodyClass}>
          <TextField
            label="ロール名"
            required
            autoComplete="off"
            autoFocus
            error={errors.name?.message}
            {...register("name")}
          />
        </div>
        <DialogFooter>
          <DialogCancelButton
            onClick={onClose}
            disabledReason={pending ? "保存が終わると閉じられます" : undefined}
          />
          <Button type="submit" variant="primary" icon={submitIcon} pending={pending}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </ModalDialog>
  );
};

export const AddRoleDialog: React.FC<{ domainId: number; onClose: () => void }> = ({
  domainId,
  onClose,
}) => {
  const mutation = useCreateRoleMutation(domainId);
  const createdId = useRef<number | null>(null);
  return (
    <RoleNameDialog
      title="ロールの追加"
      icon={ActionIcons.create}
      submitLabel="ロールを追加"
      submitIcon={ActionIcons.create}
      pending={mutation.isPending}
      onSubmit={async (name) => {
        createdId.current = (await mutation.mutateAsync(name)).id;
      }}
      onClose={onClose}
      // 追加した列のメニューへ移す。
      // 閉じた時点で列がまだ無ければ、列を描画したときに移す
      returnFocusTo={() => {
        const id = createdId.current;
        if (id === null) return null;
        const button = roleMenuOf(id);
        if (!button) reserveMenuFocus(id);
        return button;
      }}
    />
  );
};

interface RoleHeaderMenuProps {
  domainId: number;
  roles: readonly AuthzRole[];
  index: number;
  isAdmin: boolean;
  /** 並べ替えの結果を読み上げる */
  announce: (text: string) => void;
  /** 削除して列が無くなったときにフォーカスを移す要素の id */
  fallbackFocusId: string;
}

/** 列見出しのロールの操作（名前の変更・並べ替え・削除） */
export const RoleHeaderMenu: React.FC<RoleHeaderMenuProps> = ({
  domainId,
  roles,
  index,
  isAdmin,
  announce,
  fallbackFocusId,
}) => {
  const role = roles[index] as AuthzRole;
  const deleteAction = useConfirmDeleteAction();
  const [renaming, setRenaming] = useState(false);
  const rename = useRenameRoleMutation(domainId);
  const reorder = useReorderRolesMutation(domainId);
  const remove = useDeleteRoleMutation(domainId);

  // 追加や並べ替えの後に、この列が描画されてからフォーカスする
  useLayoutEffect(() => focusPendingMenu(role.id, index));

  const move = (offset: -1 | 1) => {
    const ids = roles.map((r) => r.id);
    const target = index + offset;
    [ids[index], ids[target]] = [ids[target] as number, ids[index] as number];
    reorder.mutate(ids);
    focusRoleMenu(role.id, target);
    announce(`ロール「${role.name}」を${offset < 0 ? "左" : "右"}へ移動しました`);
  };

  const removeRole = async () => {
    // 列ごとメニューのボタンが消えるので、隣の列（無ければ「ロールを追加」）へフォーカスを移す
    const neighbor = roles[index + 1] ?? roles[index - 1];
    try {
      await remove.mutateAsync(role);
    } catch {
      // 通知とログは MutationCache が出す。列は残るので、そのメニューのボタンへ戻す
      requestAnimationFrame(() => focusIfLost(roleMenuOf(role.id)));
      return;
    }
    if (!neighbor) reserveAddRoleFocus();
    requestAnimationFrame(() =>
      focusIfLost(
        (neighbor && roleMenuOf(neighbor.id)) ?? document.getElementById(fallbackFocusId),
      ),
    );
  };
  const removeAction = deleteAction({
    title: `ロール「${role.name}」を削除してもよろしいですか？`,
    pending: remove.isPending,
    onConfirm: removeRole,
    onCancel: () => focusRoleMenu(role.id),
  });

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            icon={Ellipsis}
            label={`ロール「${role.name}」の操作`}
            data-role-menu={role.id}
          />
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={ActionIcons.edit} onSelect={() => setRenaming(true)}>
            名前を変更
          </MenuItem>
          <MenuItem icon={ArrowLeft} disabled={index === 0} onSelect={() => move(-1)}>
            左へ移動
          </MenuItem>
          <MenuItem
            icon={ArrowRight}
            disabled={index === roles.length - 1}
            onSelect={() => move(1)}
          >
            右へ移動
          </MenuItem>
          {isAdmin && (
            <>
              <MenuSeparator />
              <MenuItem icon={removeAction.icon} danger onSelect={removeAction.onSelect}>
                {removeAction.label}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {renaming && (
        <RoleNameDialog
          title={`ロール「${role.name}」の名前を変更`}
          icon={ActionIcons.edit}
          submitLabel="保存"
          submitIcon={ActionIcons.save}
          initialName={role.name}
          pending={rename.isPending}
          onSubmit={(name) => rename.mutateAsync({ id: role.id, name })}
          onClose={() => setRenaming(false)}
          returnFocusTo={() => roleMenuOf(role.id)}
        />
      )}
    </>
  );
};

/** 削除済みのロールの列見出しに置く復元のボタン（管理者だけ） */
export const RestoreRoleButton: React.FC<{
  domainId: number;
  role: { id: number; name: string };
  /** 取り直した表に復元した列が無いとき、または取り直す前に列が消えたときにフォーカスを移す要素の id */
  fallbackFocusId: string;
}> = ({ domainId, role, fallbackFocusId }) => {
  const restore = useRestoreRoleMutation(domainId);
  return (
    <IconButton
      icon={ActionIcons.restore}
      label={`ロール「${role.name}」を復元`}
      pending={restore.isPending}
      // このボタンは列ごと消えるので、表を取り直したら有効な列のメニュー（無ければ「ロールを追加」）へ移す。
      // 列が先に消えて mutate のコールバックが呼ばれなくなることがあるので、Promise で待つ
      onClick={() =>
        restore.mutateAsync(role.id).then(
          () => {
            // 列の描画が後になったときは、描画した RoleHeaderMenu がフォーカスを移す
            reserveMenuFocus(role.id);
            requestAnimationFrame(() => {
              focusPendingMenu(role.id);
              focusIfLost(document.getElementById(fallbackFocusId));
            });
          },
          // 通知とログは MutationCache が出す
          () => undefined,
        )
      }
    />
  );
};
