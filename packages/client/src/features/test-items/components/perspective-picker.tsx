import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  CategoryPanes,
  type CategorySection,
  categoryKeyOf,
  categoryLabel,
} from "../../../shared/components/category-panes";
import { TriStateSwitch } from "../../../shared/components/switch";
import { setSelected } from "../../../shared/components/tri-state-checkbox";
import {
  type CategoryGroup,
  groupByDomainMatch,
} from "../../../shared/utils/group-by-domain-match";
import { PickerFieldset, type PickerItem, PickerItemRow } from "./picker-item-row";

export interface PerspectivePickerItem extends PickerItem {
  category: string;
  attributeIds: readonly number[];
}

interface PerspectivePickerProps {
  items: readonly PerspectivePickerItem[];
  domainAttributeIds: readonly number[];
  selected: ReadonlySet<number>;
  onChange: (next: ReadonlySet<number>) => void;
  /** その場で作った診断観点。一覧に入ったら、その分類を右に出す */
  revealId?: number | null;
}

/**
 * 診断観点を分類ごとに選ぶ。左の分類の一覧のトグルで分類の全件を選択・解除し、
 * 分類を選ぶと右にその分類の診断観点を出して個別に選べる。
 * 分類は「該当する」と「ドメインの属性に該当しない」の 2 区分に分ける。検索中は一致する分類と診断観点だけを出す。
 * 「すべての診断観点」は、検索に一致する「該当する」区分の診断観点の全件を選択・解除する（該当しない区分は含めない）
 */
export const PerspectivePicker: React.FC<PerspectivePickerProps> = ({
  items,
  domainAttributeIds,
  selected,
  onChange,
  revealId,
}) => {
  const [search, setSearch] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const revealedId = useRef<number | null | undefined>(null);
  const groups = groupByDomainMatch(items, domainAttributeIds, search);
  const matchedIds = groups.matched.flatMap((group) => group.items.map((item) => item.id));
  const selectedMatched = matchedIds.filter((id) => selected.has(id)).length;
  const selectedCount = items.filter((item) => selected.has(item.id)).length;

  // 作った診断観点は取り直した一覧に入ってから出す。items は描画のたびに作り直されるので、出した id を覚えておく
  useEffect(() => {
    if (revealId == null || revealedId.current === revealId) return;
    const key = categoryKeyOf(
      groupByDomainMatch(items, domainAttributeIds),
      (item) => item.id === revealId,
    );
    if (key === null) return;
    revealedId.current = revealId;
    setSearch("");
    setActiveKey(key);
  });

  return (
    <PickerFieldset
      legend="診断観点"
      search={search}
      onSearchChange={setSearch}
      selectAll={{
        selectedCount: selectedMatched,
        total: matchedIds.length,
        onSelectAll: (select) => onChange(setSelected(selected, matchedIds, select)),
      }}
      selectedCount={selectedCount}
      total={items.length}
    >
      <CategoryPanes
        itemName="診断観点"
        groups={groups}
        activeKey={activeKey}
        onActiveKeyChange={setActiveKey}
        renderControl={(group, section) => (
          <CategorySwitch group={group} section={section} selected={selected} onChange={onChange} />
        )}
        renderCount={(group) =>
          `${group.items.filter((item) => selected.has(item.id)).length} / ${group.items.length}`
        }
        renderItems={(group) =>
          group.items.map((item) => (
            <PickerItemRow
              key={item.id}
              item={item}
              checked={selected.has(item.id)}
              onToggle={() => onChange(setSelected(selected, [item.id], !selected.has(item.id)))}
              inPane
            />
          ))
        }
      />
    </PickerFieldset>
  );
};

/**
 * 分類の全件を選択・解除する 3 状態のトグル。CategoryPanes が渡す属性（tabIndex、onFocus など）を受け取る
 */
const CategorySwitch: React.FC<
  Omit<React.ComponentProps<"button">, "onChange"> & {
    group: CategoryGroup<PerspectivePickerItem>;
    section: CategorySection;
    selected: ReadonlySet<number>;
    onChange: (next: ReadonlySet<number>) => void;
  }
> = ({ group, section, selected, onChange, ...props }) => {
  const ids = group.items.map((item) => item.id);
  const count = ids.filter((id) => selected.has(id)).length;
  return (
    <TriStateSwitch
      {...props}
      aria-label={`${categoryLabel(section, group.category)}をすべて選択`}
      pressed={count === 0 ? false : count === ids.length ? true : "mixed"}
      onPressedChange={(pressed) => onChange(setSelected(selected, ids, pressed))}
    />
  );
};
