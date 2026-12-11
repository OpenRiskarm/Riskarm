import type { ScanRunEndpoint } from "@riskarm/shared";
import type React from "react";
import { useId, useMemo } from "react";
import { type Control, Controller, useFieldArray } from "react-hook-form";
import { describeError } from "../../../shared/api/query-client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, IconButton } from "../../../shared/components/button";
import { ComboboxField, type ComboboxOption } from "../../../shared/components/combobox-field";
import { fieldErrorClass, labelClass } from "../../../shared/components/styles";
import { useRowActionFocus } from "../../../shared/hooks/use-row-action-focus";
import { useEndpointOptionsQuery } from "../../endpoints/use-endpoints";
import type { ScanRunFormInput } from "../schema";

const NO_ENDPOINTS: readonly ScanRunEndpoint[] = [];

/** 有効なエンドポイントに、保存済みの対象のうち選択肢に無いもの（削除済みなど）を加えた選択肢 */
function useScanRunEndpointOptions(domainId: number, saved: readonly ScanRunEndpoint[]) {
  const optionsQuery = useEndpointOptionsQuery(domainId);
  const options = useMemo<ComboboxOption[]>(() => {
    const active = (optionsQuery.data ?? []).map((option) => ({
      value: String(option.id),
      label: option.label,
    }));
    const activeIds = new Set(active.map((option) => option.value));
    const removed = saved
      .filter((endpoint) => !activeIds.has(String(endpoint.id)))
      .map((endpoint) => ({
        value: String(endpoint.id),
        // 選択肢の読み込み中や取得の失敗でも、削除済みと誤って示さない
        label: endpoint.deleted ? `${endpoint.label}（削除済み）` : endpoint.label,
      }));
    return [...active, ...removed];
  }, [optionsQuery.data, saved]);
  return { optionsQuery, options };
}

interface ScanRunEndpointFieldProps {
  control: Control<ScanRunFormInput>;
  domainId: number;
  savedEndpoints?: readonly ScanRunEndpoint[];
}

/** 対象エンドポイント。0件でもよい（ソースコードやドメイン全体を対象にした実行） */
export const ScanRunEndpointField: React.FC<ScanRunEndpointFieldProps> = ({
  control,
  domainId,
  savedEndpoints = NO_ENDPOINTS,
}) => {
  const { fields, append, remove } = useFieldArray({ control, name: "endpoints" });
  const { optionsQuery, options } = useScanRunEndpointOptions(domainId, savedEndpoints);
  const { listRef, addButtonRef, focusAfterChange, rowButtonProps } = useRowActionFocus(fields);
  const legendId = useId();

  return (
    <fieldset aria-labelledby={legendId}>
      <span id={legendId} className={labelClass}>
        対象エンドポイント
      </span>
      {optionsQuery.error && (
        <div role="alert" className={`mb-2 flex flex-wrap items-center gap-2 ${fieldErrorClass}`}>
          エンドポイントを取得できません: {describeError(optionsQuery.error)}
          <Button
            variant="secondary"
            outline
            size="sm"
            icon={ActionIcons.reload}
            pending={optionsQuery.isFetching}
            onClick={() => optionsQuery.refetch()}
          >
            再試行
          </Button>
        </div>
      )}
      <ol ref={listRef} className="flex flex-col gap-2">
        {fields.map((field, index) => {
          const rowName = `対象エンドポイント ${index + 1}`;
          return (
            <li key={field.id} className="flex items-start gap-2">
              <Controller
                control={control}
                name={`endpoints.${index}.endpointId`}
                render={({ field: endpoint, fieldState }) => (
                  <ComboboxField
                    ref={endpoint.ref}
                    aria-label={rowName}
                    className="min-w-0 flex-1"
                    listWidth="trigger"
                    options={options}
                    value={endpoint.value || null}
                    onChange={endpoint.onChange}
                    onBlur={endpoint.onBlur}
                    placeholder={optionsQuery.isLoading ? "読み込み中" : "選択"}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <IconButton
                icon={ActionIcons.delete}
                label={`${rowName} を削除`}
                className="mt-1 hover:text-danger-text"
                onClick={() => {
                  focusAfterChange((fields[index + 1] ?? fields[index - 1])?.id, "remove");
                  remove(index);
                }}
                {...rowButtonProps(field.id, "remove")}
              />
            </li>
          );
        })}
      </ol>
      <div ref={addButtonRef}>
        <Button
          className={fields.length > 0 ? "mt-2" : undefined}
          variant="secondary"
          size="sm"
          outline
          icon={ActionIcons.create}
          onClick={() => append({ endpointId: "" })}
        >
          対象エンドポイントを追加
        </Button>
      </div>
    </fieldset>
  );
};
