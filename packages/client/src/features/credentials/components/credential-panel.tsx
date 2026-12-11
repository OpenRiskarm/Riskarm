import { zodResolver } from "@hookform/resolvers/zod";
import { type CredentialResponse, credentialInputSchema } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button } from "../../../shared/components/button";
import { DisabledFieldset } from "../../../shared/components/disabled-fieldset";
import { SelectField, TextAreaField, TextField } from "../../../shared/components/field";
import { MultiComboboxField } from "../../../shared/components/multi-combobox-field";
import { type RowAction, RowActionsMenu } from "../../../shared/components/row-actions-menu";
import { useSaveResultStatus } from "../../../shared/components/save-status";
import {
  PanelFooter,
  type PanelSiblings,
  SidePanel,
  usePanelAutoFocus,
  useReportUnsavedChanges,
} from "../../../shared/components/side-panel";
import { useConfirmDeleteAction } from "../../../shared/hooks/use-confirm-delete-action";
import { useRolesQuery } from "../../authz/use-authz";
import { useUserOptionsQuery } from "../../users/use-users";
import {
  useCreateCredentialMutation,
  useDeleteCredentialMutation,
  useUpdateCredentialMutation,
} from "../use-credentials";

interface CredentialPanelProps {
  domainId: number;
  /** null なら新規作成 */
  credential: CredentialResponse | null;
  /** 削除済みのドメインでは見るだけにする */
  readOnly: boolean;
  onClose: () => void;
  onCreated: (credential: CredentialResponse) => void;
  /** 一覧の前後のアカウント（panelSiblings で作る）。追加のパネルでは渡さない */
  siblings?: PanelSiblings;
  /** 閉じたときにフォーカスを戻す、一覧の中の今のアカウントのリンク */
  returnFocusTo?: () => HTMLElement | null;
}

type FormInput = z.input<typeof credentialInputSchema>;
type FormOutput = z.output<typeof credentialInputSchema>;

function toFormValues(credential: CredentialResponse | null): FormInput {
  return {
    username: credential?.username ?? "",
    password: credential?.password ?? "",
    note: credential?.note ?? "",
    roleId: credential?.role?.id ?? null,
    userIds: credential?.users.map((user) => user.id) ?? [],
  };
}

/** 診断に使うアカウントの追加・編集 */
export const CredentialPanel: React.FC<CredentialPanelProps> = ({
  domainId,
  credential,
  readOnly,
  onClose,
  onCreated,
  siblings,
  returnFocusTo,
}) => (
  <SidePanel
    title={credential === null ? "アカウントの追加" : credential.username}
    onClose={onClose}
    siblings={siblings}
    itemLabel={credential?.username}
    returnFocusTo={returnFocusTo}
    menu={
      credential &&
      !readOnly && (
        <CredentialMenu
          // 別のアカウントへ移ったら、削除中の表示を前のアカウントに残さない
          key={credential.id}
          domainId={domainId}
          credential={credential}
          onDeleted={onClose}
        />
      )
    }
  >
    <CredentialForm
      // 別のアカウントを開いたら、入力を作り直す
      key={credential?.id ?? "new"}
      domainId={domainId}
      credential={credential}
      readOnly={readOnly}
      onCreated={onCreated}
    />
  </SidePanel>
);

/**
 * 「…」メニューに入れるアカウントの削除。パネルの見出しと一覧の行の両方で使う
 *
 * @example
 * <RowActionsMenu items={[useDeleteCredentialAction(domainId, credential, onDeleted)]} />
 */
export function useDeleteCredentialAction(
  domainId: number,
  credential: CredentialResponse,
  onDeleted: () => void,
): RowAction {
  const deleteAction = useConfirmDeleteAction();
  const deleteMutation = useDeleteCredentialMutation(domainId);
  return deleteAction({
    title: `アカウント「${credential.username}」を削除してもよろしいですか？`,
    irreversible: true,
    pending: deleteMutation.isPending,
    onConfirm: () => deleteMutation.mutate(credential.id, { onSuccess: onDeleted }),
  });
}

const CredentialMenu: React.FC<{
  domainId: number;
  credential: CredentialResponse;
  onDeleted: () => void;
}> = ({ domainId, credential, onDeleted }) => {
  const action = useDeleteCredentialAction(domainId, credential, onDeleted);
  // ドメインの見出しの「その他の操作」と区別する
  return <RowActionsMenu label="アカウントの操作" items={[action]} />;
};

const CredentialForm: React.FC<{
  domainId: number;
  credential: CredentialResponse | null;
  readOnly: boolean;
  onCreated: (credential: CredentialResponse) => void;
}> = ({ domainId, credential, readOnly, onCreated }) => {
  const createMutation = useCreateCredentialMutation(domainId);
  const updateMutation = useUpdateCredentialMutation(domainId);
  const rolesQuery = useRolesQuery(domainId);
  const usersQuery = useUserOptionsQuery();
  // パネルを開いたら入力欄へフォーカスを移す。前後のアカウントへ移った後は移さない
  const autoFocus = usePanelAutoFocus();
  const formId = useId();

  const roleOptions = useMemo(() => {
    const options = (rolesQuery.data ?? []).map((role) => ({ value: role.id, label: role.name }));
    // 削除されたロールも、紐づけたままなら選択肢に残す（無いと「なし」が選ばれて見える）
    const linked = credential?.role;
    if (linked && !options.some((option) => option.value === linked.id)) {
      options.push({
        value: linked.id,
        label: linked.deleted ? `${linked.name}（削除済み）` : linked.name,
      });
    }
    return options;
  }, [rolesQuery.data, credential?.role]);
  const userOptions = useMemo(() => {
    const options = (usersQuery.data ?? []).map((user) => ({
      value: String(user.id),
      label: user.label,
    }));
    // 選択肢の取得前や取得の失敗でも、割り当て済みのユーザーを欄に表示して外せるようにする
    for (const user of credential?.users ?? []) {
      if (!options.some((option) => option.value === String(user.id))) {
        options.push({ value: String(user.id), label: user.username });
      }
    }
    return options;
  }, [usersQuery.data, credential?.users]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(credentialInputSchema),
    mode: "onTouched",
    defaultValues: toFormValues(credential),
  });
  useReportUnsavedChanges(isDirty);
  const saveResult = useSaveResultStatus(isDirty);

  const onSubmit = (values: FormOutput) => {
    if (credential) {
      updateMutation.mutate(
        { id: credential.id, params: values },
        {
          onSuccess: (updated) => {
            reset(toFormValues(updated));
            saveResult.markSaved();
          },
        },
      );
    } else {
      createMutation.mutate(values, { onSuccess: onCreated });
    }
  };

  const pending = createMutation.isPending || updateMutation.isPending;

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <DisabledFieldset disabled={readOnly || pending}>
        {/* ブラウザが Riskarm のログインとして保存しないよう、パスワードも type="text" にする */}
        <TextField
          label="ユーザー名"
          required
          autoComplete="off"
          autoFocus={autoFocus && !readOnly}
          error={errors.username?.message}
          {...register("username")}
        />
        <TextField
          label="パスワード"
          required
          autoComplete="off"
          inputClassName="font-mono"
          error={errors.password?.message}
          {...register("password")}
        />
        <Controller
          control={control}
          name="roleId"
          render={({ field }) => (
            <SelectField
              label="ロール"
              ref={field.ref}
              name={field.name}
              value={field.value ?? ""}
              onChange={(event) =>
                field.onChange(event.target.value === "" ? null : Number(event.target.value))
              }
              onBlur={field.onBlur}
              error={errors.roleId?.message}
            >
              <option value="">なし</option>
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
          )}
        />
        <Controller
          control={control}
          name="userIds"
          render={({ field, fieldState }) => (
            <MultiComboboxField
              label="使用者"
              ref={field.ref}
              options={userOptions}
              value={(field.value ?? []).map(String)}
              onChange={(ids) => field.onChange(ids.map(Number))}
              onBlur={field.onBlur}
              placeholder="使用者を選択"
              error={fieldState.error?.message}
            />
          )}
        />
        <TextAreaField label="メモ" rows={3} error={errors.note?.message} {...register("note")} />
      </DisabledFieldset>
      {!readOnly && (
        <PanelFooter status={credential && saveResult.element}>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={credential ? ActionIcons.save : ActionIcons.create}
            pending={pending}
          >
            {credential ? "保存" : "アカウントを追加"}
          </Button>
        </PanelFooter>
      )}
    </form>
  );
};
