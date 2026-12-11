import * as RovingFocusGroup from "@radix-ui/react-roving-focus";
import type React from "react";
import { useId, useRef } from "react";
import type { CategoryGroup, DomainMatchGroups } from "../utils/group-by-domain-match";
import { SectionHeading } from "./section-heading";
import { Skeleton } from "./skeleton";
import { insetFocusRingClass } from "./styles";

export type CategorySection = keyof DomainMatchGroups<unknown>;

const SECTION_TITLES: Record<CategorySection, string> = {
  matched: "該当する分類",
  unmatched: "ドメインの属性に該当しない分類",
};
const SECTIONS = Object.keys(SECTION_TITLES) as CategorySection[];
const UNMATCHED_SUFFIX = "（ドメインの属性に該当しない）";

/** 同じ分類が 2 つの区分に出るので、区分と分類の組で分類を識別する */
export const categoryKey = (section: CategorySection, category: string) => `${section}:${category}`;

/** 読み上げの分類の名前。同じ分類が 2 つの区分に出ても区別できるよう、該当しない区分では区分を含める */
export const categoryLabel = (section: CategorySection, category: string) =>
  section === "unmatched" ? `${category}${UNMATCHED_SUFFIX}` : category;

interface CategoryPanesProps<T> {
  /** 一覧の項目の名前（「診断観点」「テンプレート」）。分類の一覧と右のペインの読み上げの名前に使う */
  itemName: string;
  groups: DomainMatchGroups<T>;
  /**
   * 右に出している分類。一覧に無いときは、別の区分にある同じ分類（ドメインの属性の取り直しで区分が変わったなど）、
   * それも無ければ（null や検索で外れたなど）先頭の分類を出す
   */
  activeKey: string | null;
  onActiveKeyChange: (key: string) => void;
  /** 「該当する」区分の見出し。ドメインの属性で区別できないときに変える */
  matchedTitle?: string;
  /**
   * 分類の行の先頭に置く操作（分類の全件を選ぶトグルなど）。渡すと、これが分類の一覧のキーボード操作の対象になる。
   * 受け取った属性（tabIndex、onFocus など）を button に渡す部品にする
   */
  renderControl?: (group: CategoryGroup<T>, section: CategorySection) => React.ReactElement;
  /** 分類の行の右端に出す件数 */
  renderCount: (group: CategoryGroup<T>) => React.ReactNode;
  /** 右のペインの行（li）。行の中の操作の対象は PaneItem で包む */
  renderItems: (group: CategoryGroup<T>) => React.ReactNode;
  /** 右のペインを 1 つを選ぶ listbox にする。行は role="option" の li を PaneItem で包む */
  listbox?: boolean;
  /** 右のペインの見出しの行の右端に置く操作（並び順など） */
  itemsHeaderEnd?: React.ReactNode;
  /**
   * 選んでいる項目の PaneItem の tabStopId。分類を切り替えて戻ったときも、右のペインへ移ったフォーカスをこの行に入れる。
   * 表示中の分類に無いときは先頭の行に入る
   */
  selectedItemId?: string;
}

const groupKeys = <T,>(groups: DomainMatchGroups<T>) =>
  SECTIONS.flatMap((section) =>
    groups[section].map((group) => ({ section, group, key: categoryKey(section, group.category) })),
  );

/** 右のペインの行の中の、上下の矢印キーで移動する操作の対象（チェックボックスやボタン） */
export const PaneItem: React.FC<{ children: React.ReactElement; tabStopId?: string }> = ({
  children,
  tabStopId,
}) => (
  <RovingFocusGroup.Item asChild tabStopId={tabStopId}>
    {children}
  </RovingFocusGroup.Item>
);

/**
 * 左に分類の一覧（「該当する」と「ドメインの属性に該当しない」の 2 区分）、右に選んだ分類の項目の一覧を並べる。
 * 左右の一覧はそれぞれ Tab で止まる場所を 1 つにし（roving tabindex）、↑↓・Home・End で移動する。
 * 左で移動した分類を右に出し、→ で右へ、← で左へ移る。
 *
 * @example
 * <CategoryPanes itemName="テンプレート" groups={groupByDomainMatch(...)} activeKey={key}
 *   onActiveKeyChange={setKey} renderCount={(g) => `${g.items.length}件`}
 *   renderItems={(g) => g.items.map((t) => <li key={t.id}><PaneItem><button …/></PaneItem></li>)} />
 */
export function CategoryPanes<T>({
  itemName,
  groups,
  activeKey,
  onActiveKeyChange,
  matchedTitle = SECTION_TITLES.matched,
  renderControl,
  renderCount,
  renderItems,
  listbox = false,
  itemsHeaderEnd,
  selectedItemId,
}: CategoryPanesProps<T>): React.ReactElement {
  const categoriesRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLUListElement>(null);
  const baseId = useId();
  const entries = groupKeys(groups);
  const activeCategory = activeKey?.slice(activeKey.indexOf(":") + 1);
  const active =
    entries.find((entry) => entry.key === activeKey) ??
    entries.find((entry) => entry.group.category === activeCategory) ??
    entries[0];

  if (!active) {
    return (
      <p className="border border-border px-3 py-2 text-sm text-text-secondary">
        一致する{itemName}はありません。
      </p>
    );
  }

  // 一覧のルート要素にフォーカスを移すと、Radix がその一覧の Tab の止まる場所（左は表示中の分類）へ移す
  const focusOnArrow =
    (key: "ArrowLeft" | "ArrowRight", target: React.RefObject<HTMLElement | null>) =>
    (event: React.KeyboardEvent) => {
      if (event.key !== key) return;
      event.preventDefault();
      target.current?.focus();
    };
  const titles = { ...SECTION_TITLES, matched: matchedTitle };
  // ユーザーが別の分類を選んだときだけ右の一覧を先頭から見せる。取り直しで区分が変わったときは位置を保つ
  const selectCategory = (key: string) => {
    if (key !== active.key && itemsRef.current) itemsRef.current.scrollTop = 0;
    onActiveKeyChange(key);
  };

  return (
    <div className="flex min-h-0 flex-1 border border-border">
      <RovingFocusGroup.Root
        asChild
        orientation="vertical"
        currentTabStopId={active.key}
        onCurrentTabStopIdChange={(key) => key && selectCategory(key)}
      >
        <div
          ref={categoriesRef}
          role="toolbar"
          aria-orientation="vertical"
          aria-label={`${itemName}の分類`}
          onKeyDown={focusOnArrow("ArrowRight", itemsRef)}
          className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-border"
        >
          {SECTIONS.map(
            (section) =>
              groups[section].length > 0 && (
                // fieldset は入力欄のまとまりに使う要素で、ここは分類のボタンの区分なので group にする
                // biome-ignore lint/a11y/useSemanticElements: 上の理由
                <div
                  key={section}
                  role="group"
                  aria-labelledby={`${baseId}-${section}`}
                  className="border-t border-border first:border-t-0"
                >
                  <SectionHeading
                    id={`${baseId}-${section}`}
                    className={`${paneTitleClass} sticky top-0 z-10 bg-surface-raised px-2 text-xs text-text-secondary`}
                  >
                    {titles[section]}
                  </SectionHeading>
                  <ul>
                    {groups[section].map((group, index) => {
                      const key = categoryKey(section, group.category);
                      const current = key === active.key;
                      const countId = `${baseId}-${section}-${index}`;
                      const controlId = `${countId}-control`;
                      const control = renderControl?.(group, section);
                      const nameButton = (
                        <button
                          type="button"
                          tabIndex={control ? -1 : undefined}
                          aria-current={current || undefined}
                          // 名前のボタンは矢印キーの移動の対象に入らないので、押したらフォーカスを同じ行のトグルに移す
                          onClick={() => {
                            selectCategory(key);
                            if (control) document.getElementById(controlId)?.focus();
                          }}
                          className={`flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 py-1.5 pr-2 pl-1 text-left text-sm ${insetFocusRingClass} ${section === "unmatched" ? "text-text-secondary" : "text-text-primary"}`}
                        >
                          <span className="min-w-0 flex-1 wrap-anywhere">
                            {group.category}
                            {section === "unmatched" && (
                              <span className="sr-only">{UNMATCHED_SUFFIX}</span>
                            )}
                          </span>
                          <span
                            id={countId}
                            className="shrink-0 text-xs tabular-nums text-text-secondary"
                          >
                            {renderCount(group)}
                          </span>
                        </button>
                      );
                      return (
                        <li
                          key={key}
                          className="selection-bar-start flex items-center gap-1 pl-2 hover:bg-row-hover has-aria-[current=true]:selection-bar-on has-aria-[current=true]:bg-selected"
                        >
                          {control ? (
                            <>
                              <RovingFocusGroup.Item
                                asChild
                                tabStopId={key}
                                id={controlId}
                                aria-describedby={countId}
                              >
                                {control}
                              </RovingFocusGroup.Item>
                              {nameButton}
                            </>
                          ) : (
                            <RovingFocusGroup.Item asChild tabStopId={key}>
                              {nameButton}
                            </RovingFocusGroup.Item>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ),
          )}
        </div>
      </RovingFocusGroup.Root>
      <section aria-labelledby={`${baseId}-active`} className="flex min-w-0 flex-1 flex-col">
        {/* 見出しの名前に操作の文字が混ざらないよう、操作は見出しの外に並べる */}
        <div className={`${paneTitleClass} gap-2 px-3`}>
          <SectionHeading
            id={`${baseId}-active`}
            className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-sm text-text-primary"
          >
            {active.group.category}
            {active.section === "unmatched" && (
              <span className="text-xs font-normal text-text-secondary">
                ドメインの属性に該当しない{itemName}
              </span>
            )}
          </SectionHeading>
          {itemsHeaderEnd}
        </div>
        {/* 分類を変えたら Tab の止まる場所を選んでいる行（無ければ先頭の行）に戻す。区分だけが変わったときは作り直さず、行のフォーカスを保つ */}
        <RovingFocusGroup.Root
          key={active.group.category}
          asChild
          orientation="vertical"
          defaultCurrentTabStopId={selectedItemId}
        >
          <ul
            ref={itemsRef}
            role={listbox ? "listbox" : undefined}
            aria-labelledby={`${baseId}-active`}
            onKeyDown={focusOnArrow("ArrowLeft", categoriesRef)}
            className="min-h-0 flex-1 overflow-y-auto px-1 pb-1"
          >
            {renderItems(active.group)}
          </ul>
        </RovingFocusGroup.Root>
      </section>
    </div>
  );
}

/** 2 つのペインの形の読み込み中の表示。CategoryPanes と同じ枠に、左に短い行、右に長い行を並べる */
export const CategoryPanesSkeleton: React.FC = () => (
  <div aria-busy="true" className="flex min-h-0 flex-1 border border-border">
    <span role="status" className="sr-only">
      読み込み中
    </span>
    <div className="flex w-72 shrink-0 flex-col gap-3 border-r border-border p-3">
      {["w-3/4", "w-1/2", "w-2/3", "w-3/5", "w-2/5"].map((width) => (
        <Skeleton key={width} className={`h-4 ${width}`} />
      ))}
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">
      {["w-5/6", "w-3/4", "w-full", "w-2/3", "w-4/5"].map((width) => (
        <Skeleton key={width} className={`h-4 ${width}`} />
      ))}
    </div>
  </div>
);

/** 左の区分と右の分類名の見出し。高さと下端の線をそろえ、左右の最初の行の上端を合わせる */
const paneTitleClass = "flex min-h-9 shrink-0 items-center border-b border-border py-1 font-medium";

/** 指定した項目が入っている分類。その場で作った項目を右に出すときに使う */
export function categoryKeyOf<T>(groups: DomainMatchGroups<T>, match: (item: T) => boolean) {
  return groupKeys(groups).find(({ group }) => group.items.some(match))?.key ?? null;
}
