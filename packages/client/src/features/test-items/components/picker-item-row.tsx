import type React from "react";
import { useId } from "react";
import { PaneItem } from "../../../shared/components/category-panes";
import { SearchField } from "../../../shared/components/search-field";
import { checkboxClass } from "../../../shared/components/styles";
import { TriStateCheckbox } from "../../../shared/components/tri-state-checkbox";
import { AttributeBadges } from "../../attributes/components/attribute-fields";

export interface PickerItem {
  id: number;
  label: string;
  /** 対象メソッドなど、名前の後ろに小さく出す補足 */
  detail?: string;
  /** 診断観点の属性。該当する・しないの理由がわかるよう名前の後ろに出す */
  attributeIds?: readonly number[];
}

/**
 * 選択の一覧の 1 行。名前の後ろに補足と属性を小さく出す。
 * CategoryPanes の右のペインに置くときは inPane にし、チェックボックスを矢印キーで移動する対象にする
 */
export const PickerItemRow: React.FC<{
  item: PickerItem;
  checked: boolean;
  onToggle: () => void;
  inPane?: boolean;
}> = ({ item, checked, onToggle, inPane = false }) => {
  const checkboxId = useId();
  const checkbox = (
    <input
      id={checkboxId}
      type="checkbox"
      className={`${checkboxClass} mt-0.5 shrink-0`}
      checked={checked}
      onChange={onToggle}
    />
  );
  return (
    // 属性の一覧（ul）は label の中に置けないので、行の中で label の横に並べる
    <li data-picker-item={item.id} className="flex items-start gap-2 px-1 py-1 hover:bg-row-hover">
      <label
        htmlFor={checkboxId}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-sm text-text-primary"
      >
        {inPane ? <PaneItem>{checkbox}</PaneItem> : checkbox}
        <span className="wrap-anywhere">
          {item.label}
          {item.detail && <span className="ml-2 text-xs text-text-secondary">{item.detail}</span>}
        </span>
      </label>
      {item.attributeIds && item.attributeIds.length > 0 && (
        <AttributeBadges ids={item.attributeIds} />
      )}
    </li>
  );
};

interface PickerFieldsetProps {
  /** グループの名前（「エンドポイント」「診断観点」）。検索欄とすべての選択の名前にも使う */
  legend: string;
  /** 検索欄の id。ダイアログを開いたときにフォーカスする欄に使う */
  searchId?: string;
  search: string;
  onSearchChange: (value: string) => void;
  /** すべての選択の対象になる項目の数と、そのうち選択中の数 */
  selectAll: { selectedCount: number; total: number; onSelectAll: (select: boolean) => void };
  /** 右端に出す、全体の選択中の数と全体の数 */
  selectedCount: number;
  total: number;
  /** 一覧。残りの高さを使う */
  children: React.ReactNode;
}

/**
 * 診断項目の作成の列。見出し・検索欄・すべての選択の行を同じ形にして、左右の列の高さをそろえる
 */
export const PickerFieldset: React.FC<PickerFieldsetProps> = ({
  legend,
  searchId,
  search,
  onSearchChange,
  selectAll,
  selectedCount,
  total,
  children,
}) => (
  <fieldset className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
    <legend className="mb-2 text-sm font-medium text-text-primary">{legend}</legend>
    <SearchField
      id={searchId}
      label={`${legend}を検索`}
      value={search}
      onValueChange={onSearchChange}
    />
    <div className="flex h-8 items-center justify-between gap-2 text-sm">
      <TriStateCheckbox {...selectAll} label={`すべての${legend}`} />
      {/* グループ名（legend）に件数を含めると選ぶたびに名前が変わるので、別に置く */}
      <span className="tabular-nums text-text-secondary">
        {selectedCount} / {total}
      </span>
    </div>
    {children}
  </fieldset>
);
