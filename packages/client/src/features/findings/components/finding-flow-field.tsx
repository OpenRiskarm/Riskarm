import type React from "react";
import { type Control, Controller } from "react-hook-form";
import { MultiComboboxField } from "../../../shared/components/multi-combobox-field";
import { OptionsLoadErrors } from "../../../shared/components/options-load-errors";
import type { useFlowChoiceOptions } from "../../flows/use-flows";
import type { FindingFormInput } from "../schema";

/** 関係する遷移フローを複数選ぶ欄。紐づけのダイアログで遷移フローの診断項目を選んだときも、その遷移フローが入る */
export const FindingFlowField: React.FC<{
  control: Control<FindingFormInput>;
  /** useFlowChoiceOptions の結果。送信前の確認にも使うのでフォームが持つ */
  flowOptions: ReturnType<typeof useFlowChoiceOptions>;
}> = ({ control, flowOptions: { flowsQuery, options } }) => (
  <div>
    <OptionsLoadErrors sources={[{ label: "遷移フロー", query: flowsQuery }]} />
    <Controller
      control={control}
      name="flowIds"
      render={({ field, fieldState }) => (
        <MultiComboboxField
          label="関係する遷移フロー"
          ref={field.ref}
          options={options}
          value={(field.value ?? []).map(String)}
          onChange={(ids) => field.onChange(ids.map(Number))}
          onBlur={field.onBlur}
          placeholder={flowsQuery.isLoading ? "読み込み中" : "遷移フローを選択"}
          error={fieldState.error?.message}
        />
      )}
    />
  </div>
);
