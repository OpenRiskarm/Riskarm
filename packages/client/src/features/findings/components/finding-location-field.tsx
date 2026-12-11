import { zodResolver } from "@hookform/resolvers/zod";
import {
  AuthzTarget,
  authzRoleLabel,
  type EndpointOption,
  endpointInputSchema,
  type FindingLocation,
  httpMethodValues,
} from "@riskarm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import type React from "react";
import { useId, useMemo, useRef, useState } from "react";
import {
  type Control,
  Controller,
  get,
  type UseFormSetValue,
  useFieldArray,
  useForm,
  useFormState,
  useWatch,
} from "react-hook-form";
import type { z } from "zod";
import { ApiError } from "../../../shared/api/client";
import { describeError } from "../../../shared/api/query-client";
import { endpointsKeys } from "../../../shared/api/query-keys";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { ComboboxField, toTextOptions } from "../../../shared/components/combobox-field";
import { SelectField, TextField } from "../../../shared/components/field";
import {
  DialogCancelButton,
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "../../../shared/components/modal-dialog";
import { OptionsLoadErrors } from "../../../shared/components/options-load-errors";
import { fieldErrorClass } from "../../../shared/components/styles";
import { useRowActionFocus } from "../../../shared/hooks/use-row-action-focus";
import { MISSING_ROLE, showRoleField, useRoleChoiceOptions } from "../../authz/use-authz";
import {
  MISSING_ENDPOINT,
  useCreateEndpointMutation,
  useEndpointChoiceOptions,
} from "../../endpoints/use-endpoints";
import {
  emptyLocationRow,
  type FindingFormInput,
  parseRoleChoice,
  roleChoiceValue,
} from "../schema";

/** 見出し行と入力行で同じ幅配分にする */
const ENDPOINT_CLASS = "min-w-0 flex-2";
const PARAMETER_CLASS = "min-w-0 flex-1";
const ROLE_CLASS = "min-w-0 flex-1";
const ACTIONS_CLASS = "flex w-20 shrink-0 items-center justify-end gap-0.5";

interface FindingLocationFieldProps {
  control: Control<FindingFormInput>;
  setValue: UseFormSetValue<FindingFormInput>;
  domainId: number;
  /** useLocationEndpointOptions の結果。送信前の確認にも使うのでフォームが持つ */
  endpointOptions: ReturnType<typeof useLocationEndpointOptions>;
  /** useLocationRoleOptions の結果。送信前の確認にも使うのでフォームが持つ */
  roleOptions: ReturnType<typeof useLocationRoleOptions>;
}

const NO_LOCATIONS: readonly FindingLocation[] = [];

export const OTHER_NOT_SPLIT =
  "このエンドポイントは他の利用者のデータの行に分けていません。ロールを選び直してください";

/**
 * 発生箇所のエンドポイントの選択肢（useEndpointChoiceOptions）に、他の利用者のデータの行に分けたかの判定を加える。
 * isMissing は、下書きの復元や他の人の削除で選択肢に無くなった値か（読み込みが終わってから判定する）。
 */
export function useLocationEndpointOptions(
  domainId: number,
  savedLocations: readonly FindingLocation[] = NO_LOCATIONS,
) {
  const choices = useEndpointChoiceOptions(domainId, savedLocations);
  const { optionsQuery } = choices;
  const splitIds = new Set(
    (optionsQuery.data ?? []).filter((option) => option.split).map((option) => String(option.id)),
  );
  /** 他の利用者のデータの選択肢を出す行か。分割を解除したエンドポイントで選んでいる行はサーバーが拒む */
  const isSplit = (endpointId: string) => splitIds.has(endpointId);
  /**
   * 分割していないエンドポイントで他の利用者のデータを選んでいる（読み込みが終わってから判定する）。
   * 保存済みの紐づけは、エンドポイントやロールが削除されて分割を解除した後もサーバーがそのまま受け付けるので含めない
   */
  const isOtherNotSplit = (row: { endpointId: string; roleId?: string }) => {
    const { roleId, target } = parseRoleChoice(row.roleId ?? "");
    return (
      optionsQuery.isSuccess &&
      row.endpointId !== "" &&
      target === AuthzTarget.OTHER &&
      !isSplit(row.endpointId) &&
      !savedLocations.some(
        (location) =>
          String(location.endpointId) === row.endpointId &&
          location.role?.id === roleId &&
          location.role.target === AuthzTarget.OTHER,
      )
    );
  };
  return { ...choices, isSplit, isOtherNotSplit };
}

/**
 * 発生箇所のロール（認可マトリクスの列）の選択肢。options は自分のデータで、値は useRoleChoiceOptions と同じロールの id。
 * others は他の利用者のデータの選択肢で、分割したエンドポイントの行と、すでに選んでいる行にだけ出す
 */
export function useLocationRoleOptions(
  domainId: number,
  savedLocations: readonly FindingLocation[] = NO_LOCATIONS,
) {
  const { rolesQuery, options } = useRoleChoiceOptions(domainId, savedLocations);
  const others = useMemo(
    () =>
      options.map((option) => ({
        value: roleChoiceValue(Number(option.value), AuthzTarget.OTHER),
        label: authzRoleLabel({ name: option.label, target: AuthzTarget.OTHER }),
      })),
    [options],
  );
  const values = new Set([...options, ...others].map((option) => option.value));
  const isMissing = (value: string | undefined) =>
    rolesQuery.isSuccess && Boolean(value) && !values.has(value ?? "");
  return { rolesQuery, options, others, isMissing };
}

/** 発生箇所の一覧。行ごとにエンドポイントを選び、パラメータを入力する。未登録のエンドポイントはその場で登録できる */
export const FindingLocationField: React.FC<FindingLocationFieldProps> = ({
  control,
  setValue,
  domainId,
  endpointOptions: { optionsQuery, options, isMissing, isSplit, isOtherNotSplit },
  roleOptions: { rolesQuery, options: roles, others: otherRoles, isMissing: isMissingRole },
}) => {
  const rows = useWatch({ control, name: "locations" });
  const showRoles = showRoleField(
    roles,
    (rows ?? []).some((row) => Boolean(row.roleId)),
  );
  const name = "locations";
  const { fields, append, move, remove } = useFieldArray({ control, name });
  const { errors } = useFormState({ control, name });
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);
  const [creating, setCreating] = useState<{ query: string; rowId: string; key: number } | null>(
    null,
  );
  const baseId = useId();
  const listErrorId = useId();
  const listError: string | undefined =
    get(errors, `${name}.root.message`) ?? get(errors, `${name}.message`);
  const comboboxId = (rowId: string) => `${baseId}-${rowId}-endpoint`;

  return (
    <div>
      <OptionsLoadErrors
        sources={[
          { label: "エンドポイント", query: optionsQuery },
          { label: "ロール", query: rolesQuery },
        ]}
      />
      {fields.length > 0 && (
        // 各欄は aria-label で名前を持つので、見出しは見た目だけにする
        <div aria-hidden="true" className="mb-1 flex gap-2 text-xs font-medium text-text-secondary">
          <span className={ENDPOINT_CLASS}>エンドポイント</span>
          <span className={PARAMETER_CLASS}>パラメータ</span>
          {showRoles && <span className={ROLE_CLASS}>ロール（認可）</span>}
          <span className={ACTIONS_CLASS} />
        </div>
      )}
      <ol
        ref={listRef}
        aria-describedby={listError ? listErrorId : undefined}
        className="flex flex-col gap-2"
      >
        {fields.map((field, index) => {
          const rowName = `発生箇所 ${index + 1}`;
          return (
            <li key={field.id} className="flex items-start gap-2">
              <Controller
                control={control}
                name={`locations.${index}.endpointId`}
                render={({ field: endpoint, fieldState }) => {
                  // 下書きの復元や他の人の削除で、選択肢に無いエンドポイントを指していることがある
                  const missing = isMissing(endpoint.value ?? "");
                  return (
                    <div className={ENDPOINT_CLASS}>
                      <ComboboxField
                        id={comboboxId(field.id)}
                        ref={endpoint.ref}
                        aria-label={`${rowName} エンドポイント`}
                        listWidth="trigger"
                        options={options}
                        value={endpoint.value || null}
                        onChange={endpoint.onChange}
                        onBlur={endpoint.onBlur}
                        placeholder={optionsQuery.isLoading ? "読み込み中" : "選択"}
                        onCreate={(query) =>
                          setCreating({ query, rowId: field.id, key: Date.now() })
                        }
                        error={
                          fieldState.error?.message ?? (missing ? MISSING_ENDPOINT : undefined)
                        }
                      />
                    </div>
                  );
                }}
              />
              <Controller
                control={control}
                name={`locations.${index}.parameter`}
                render={({ field: parameter, fieldState }) => (
                  <div className={PARAMETER_CLASS}>
                    <TextField
                      aria-label={`${rowName} パラメータ`}
                      ref={parameter.ref}
                      name={parameter.name}
                      value={parameter.value ?? ""}
                      onChange={parameter.onChange}
                      onBlur={parameter.onBlur}
                      error={fieldState.error?.message}
                    />
                  </div>
                )}
              />
              {showRoles && (
                <Controller
                  control={control}
                  name={`locations.${index}.roleId`}
                  render={({ field: role, fieldState }) => (
                    <div className={ROLE_CLASS}>
                      <SelectField
                        aria-label={`${rowName} ロール`}
                        ref={role.ref}
                        name={role.name}
                        value={role.value ?? ""}
                        onChange={role.onChange}
                        onBlur={role.onBlur}
                        error={
                          fieldState.error?.message ??
                          (isMissingRole(role.value)
                            ? MISSING_ROLE
                            : rows?.[index] && isOtherNotSplit(rows[index])
                              ? OTHER_NOT_SPLIT
                              : undefined)
                        }
                      >
                        <option value="">指定しない</option>
                        {/* 選択肢に無い値も選ばれた状態で見せる。無いと「指定しない」が選ばれて見え、選び直しても change が起きない */}
                        {role.value &&
                          ![...roles, ...otherRoles].some(
                            (option) => option.value === role.value,
                          ) && (
                            <option value={role.value} disabled>
                              {rolesQuery.isSuccess ? "削除されたロール" : "読み込み中"}
                            </option>
                          )}
                        {[
                          ...roles,
                          // 分割したエンドポイントの行と、他の利用者のデータを選んでいる行だけ
                          ...(isSplit(rows?.[index]?.endpointId ?? "") ||
                          otherRoles.some((option) => option.value === role.value)
                            ? otherRoles
                            : []),
                        ].map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                  )}
                />
              )}
              <div className={`${ACTIONS_CLASS} py-1`}>
                <IconButton
                  icon={ArrowUp}
                  label={`${rowName} を上へ移動`}
                  disabled={index === 0}
                  onClick={() => {
                    focusAfterChange(field.id, "up");
                    move(index, index - 1);
                  }}
                  {...rowButtonProps(field.id, "up")}
                />
                <IconButton
                  icon={ArrowDown}
                  label={`${rowName} を下へ移動`}
                  disabled={index === fields.length - 1}
                  onClick={() => {
                    focusAfterChange(field.id, "down");
                    move(index, index + 1);
                  }}
                  {...rowButtonProps(field.id, "down")}
                />
                <IconButton
                  icon={ActionIcons.delete}
                  label={`${rowName} を削除`}
                  onClick={() => {
                    focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                    remove(index);
                  }}
                  className="hover:text-danger-text"
                  {...rowButtonProps(field.id, "remove")}
                />
              </div>
            </li>
          );
        })}
      </ol>
      {listError && (
        <p id={listErrorId} role="alert" className={`mt-1 ${fieldErrorClass}`}>
          {listError}
        </p>
      )}
      <div ref={addButtonRef}>
        <Button
          className="mt-2"
          size="sm"
          icon={ActionIcons.create}
          onClick={() => append({ ...emptyLocationRow })}
        >
          発生箇所を追加
        </Button>
      </div>
      {creating && (
        <EndpointCreateDialog
          // 開くたびに作り直し、前回の入力や閉じ方に左右されないようにする
          key={creating.key}
          domainId={domainId}
          initialQuery={creating.query}
          onCreated={(endpointId) => {
            // ダイアログはモーダルなので、開いている間に行は動かない
            const index = fields.findIndex((field) => field.id === creating.rowId);
            if (index >= 0) {
              setValue(`locations.${index}.endpointId`, String(endpointId), {
                shouldDirty: true,
                shouldValidate: true,
              });
            }
          }}
          onClose={() => setCreating(null)}
          returnFocusTo={() => document.getElementById(comboboxId(creating.rowId))}
        />
      )}
    </div>
  );
};

const METHOD_OPTIONS = toTextOptions(httpMethodValues);

const endpointFormSchema = endpointInputSchema.pick({ origin: true, method: true, path: true });

type EndpointFormInput = z.input<typeof endpointFormSchema>;
type EndpointFormData = z.output<typeof endpointFormSchema>;

/** 「POST /login」「https://api.example.com/login」のような入力から、登録欄の初期値を作る */
export function parseEndpointQuery(query: string): Required<EndpointFormInput> {
  const [first = "", ...rest] = query.trim().split(/\s+/);
  // 拡張メソッド（PROPFIND など）も受け付ける。形式はサーバーの httpMethodSchema と同じ
  const hasMethod = rest.length > 0 && /^[A-Za-z]{1,20}$/.test(first);
  const target = hasMethod ? rest.join(" ") : query.trim();
  const method = hasMethod ? first.toUpperCase() : "GET";
  if (/^https?:\/\//i.test(target)) {
    try {
      const url = new URL(target);
      // {id} のようなパス変数をエンコードしたまま入れない
      return { method, origin: url.origin, path: decodeURI(url.pathname) };
    } catch {
      // URL として読めなければ入力のままパスに入れる。登録時に検証する
    }
  }
  return { method, origin: "", path: target };
}

interface EndpointCreateDialogProps {
  domainId: number;
  initialQuery: string;
  onCreated: (endpointId: number) => void;
  onClose: () => void;
  /** 閉じた後にフォーカスを戻す要素 */
  returnFocusTo: () => HTMLElement | null;
}

/**
 * エンドポイントをその場で登録するダイアログ。Finding のフォームの中で開くため body へ出し、
 * 送信イベントが外側のフォームへ伝わらないようにする。
 */
const EndpointCreateDialog: React.FC<EndpointCreateDialogProps> = ({
  domainId,
  initialQuery,
  onCreated,
  onClose,
  returnFocusTo,
}) => {
  const titleId = useId();
  const createMutation = useCreateEndpointMutation(domainId);
  const queryClient = useQueryClient();
  const [conflict, setConflict] = useState<string | null>(null);
  const pathRef = useRef<HTMLInputElement | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<EndpointFormInput, unknown, EndpointFormData>({
    resolver: zodResolver(endpointFormSchema),
    defaultValues: parseEndpointQuery(initialQuery),
  });

  const pathField = register("path");

  // 登録中に閉じると、取り消したはずの選択が後から入るので、終わるまで閉じさせない
  const close = () => {
    if (!createMutation.isPending) onClose();
  };

  const submit = handleSubmit(async (data) => {
    setConflict(null);
    try {
      const created = await createMutation.mutateAsync(data);
      // 取り直しが終わる前でも選んだ行に表示名を出し、その後にもう一度取り直してサーバーと揃える
      // （登録の通知で始まった取り直しは、この追加より先に終わっていることがある）
      const { id, method, origin, path, label } = created;
      queryClient.setQueryData<EndpointOption[]>(endpointsKeys.options(domainId), (old = []) =>
        old.some((option) => option.id === id)
          ? old
          : [...old, { id, method, origin, path, label, split: false }],
      );
      void queryClient.invalidateQueries({ queryKey: endpointsKeys.options(domainId) });
      onCreated(id);
      onClose();
    } catch (error) {
      // 重複は入力を直せば解決するのでダイアログに出す。それ以外の通知とログは MutationCache が出す
      if (error instanceof ApiError && error.status === 409) {
        setConflict(describeError(error));
      }
    }
  });

  return (
    <ModalDialog
      aria-labelledby={titleId}
      onDismiss={onClose}
      // 登録中に閉じると、取り消したはずの選択が後から入る
      preventDismiss={createMutation.isPending}
      initialFocus={() => pathRef.current}
      returnFocusTo={returnFocusTo}
    >
      <form noValidate onSubmit={submit}>
        <DialogHeader id={titleId} icon={ActionIcons.create}>
          エンドポイントの追加
        </DialogHeader>
        <div className={dialogBodyClass}>
          {conflict && (
            <p role="alert" className={fieldErrorClass}>
              {conflict}
            </p>
          )}
          <Controller
            control={control}
            name="method"
            render={({ field, fieldState }) => (
              <ComboboxField
                label="メソッド"
                required
                ref={field.ref}
                freeText
                options={METHOD_OPTIONS}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
          <TextField
            label="オリジン"
            placeholder="https://api.example.com"
            inputMode="url"
            autoComplete="off"
            error={errors.origin?.message}
            {...register("origin")}
          />
          <TextField
            label="パス"
            required
            placeholder="/api/users/{id}"
            autoComplete="off"
            error={errors.path?.message}
            {...pathField}
            ref={(element) => {
              pathField.ref(element);
              pathRef.current = element;
            }}
          />
        </div>
        <DialogFooter>
          <DialogCancelButton
            onClick={close}
            disabledReason={createMutation.isPending ? "追加が終わると閉じられます" : undefined}
          />
          <Button
            type="submit"
            variant="primary"
            icon={ActionIcons.create}
            pending={createMutation.isPending}
          >
            エンドポイントを追加
          </Button>
        </DialogFooter>
      </form>
    </ModalDialog>
  );
};
