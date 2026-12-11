import { riskLevelValues, type TemplateOption } from "@riskarm/shared";
import { LayoutTemplate } from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
import { describeError } from "../../../shared/api/query-client";
import { ActionIcons } from "../../../shared/components/action-icons";
import { OverwriteBadge } from "../../../shared/components/badge";
import { Button } from "../../../shared/components/button";
import {
  CategoryPanes,
  CategoryPanesSkeleton,
  PaneItem,
} from "../../../shared/components/category-panes";
import { ErrorState } from "../../../shared/components/error-state";
import { FindingRiskBadge } from "../../../shared/components/finding-content/risk-badge";
import {
  type TemplateFields,
  templateInsertedFields,
  templateToFormValues,
} from "../../../shared/components/finding-content/template-fields";
import {
  DialogCancelButton,
  DialogFooter,
  DialogHeader,
  dialogBodyClass,
  ModalDialog,
} from "../../../shared/components/modal-dialog";
import { SearchField } from "../../../shared/components/search-field";
import { Skeleton } from "../../../shared/components/skeleton";
import { insetFocusRingClass } from "../../../shared/components/styles";
import { ToolbarSortSelect } from "../../../shared/components/table";
import { groupByDomainMatch } from "../../../shared/utils/group-by-domain-match";
import {
  AttributeBadges,
  DomainAttributesNote,
} from "../../attributes/components/attribute-fields";
import { useDomainQuery } from "../../domains/use-domains";
import {
  usePerspectiveCategoryOrder,
  usePerspectiveOptionsQuery,
} from "../../perspectives/use-perspectives";
import { useTemplateQuery } from "../../templates/use-templates";

const FEATURE_TITLE_PREFIX = /^\{機能名\}における\s*/;

/**
 * 一覧に表示するテンプレートの題名。多くの題名が「{機能名}における」で始まり、一覧で見分けにくいので除く。
 * 検索の照合と挿入する題名には元の題名を使う
 */
export const templateDisplayTitle = (title: string) => title.replace(FEATURE_TITLE_PREFIX, "");

export type TemplateSort = "name-asc" | "name-desc" | "risk-desc" | "risk-asc";

const SORT_LABELS: Record<TemplateSort, string> = {
  "name-asc": "名前の昇順",
  "name-desc": "名前の降順",
  "risk-desc": "リスクの高い順",
  "risk-asc": "リスクの低い順",
};

const nameCollator = new Intl.Collator("ja", { numeric: true });

/**
 * テンプレートの並び順。名前は一覧に出す題名で比べる。
 * リスクは危険度の順で、危険度を持たない未検出用のテンプレートはどちらの向きでも末尾に置く
 */
export function sortTemplates<T extends TemplateOption>(
  items: readonly T[],
  sort: TemplateSort,
): T[] {
  const byName = (a: T, b: T) =>
    nameCollator.compare(templateDisplayTitle(a.label), templateDisplayTitle(b.label));
  // riskLevelValues は危険度の高い順に並ぶ
  const riskRank = (item: T) => riskLevelValues.indexOf(item.riskLevel);
  const compare: Record<TemplateSort, (a: T, b: T) => number> = {
    "name-asc": byName,
    "name-desc": (a, b) => byName(b, a),
    "risk-desc": (a, b) => riskRank(a) - riskRank(b),
    "risk-asc": (a, b) => riskRank(b) - riskRank(a),
  };
  const notFoundLast = sort.startsWith("risk-")
    ? (a: T, b: T) => Number(a.notFound) - Number(b.notFound)
    : () => 0;
  return [...items].sort((a, b) => notFoundLast(a, b) || compare[sort](a, b) || byName(a, b));
}

interface TemplatePickerDialogProps {
  /** 該当するテンプレートを先に出すためのドメイン */
  domainId: number;
  templates: readonly TemplateOption[];
  /** 挿入で置き換わる欄に「上書き」を付けるための、フォームの今の値 */
  currentValues: TemplateFields;
  onSelect: (templateId: number) => void;
  onClose: () => void;
}

/**
 * Finding に挿入するテンプレートを選ぶ。左に分類の一覧（ドメインの属性に該当する分類と該当しない分類）、
 * 右に選んだ分類のテンプレートを出す。行を押すと選択になり、「挿入」で挿入する。Enter とダブルクリックでは
 * その行をすぐ挿入する。検索中は一致する分類とテンプレートだけを出す。
 * 分類の並びは診断観点の分類の表示順に合わせる。ドメインを取得できないときは、エラーを示して区分を分けずに出す。
 * 選んだテンプレートで値が入る欄の数と、入力済みの値を置き換える欄をフッターに出す
 */
export const TemplatePickerDialog: React.FC<TemplatePickerDialogProps> = ({
  domainId,
  templates,
  currentValues,
  onSelect,
  onClose,
}) => {
  const titleId = useId();
  const selectedNameId = useId();
  const insertedFieldsId = useId();
  const insertedListId = useId();
  const insertRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sort, setSort] = useState<TemplateSort>("name-asc");
  // 検索や分類の切り替えで一覧から見えなくなっても選択は残すので、フッターに名前を出す
  const selected = templates.find((template) => template.id === selectedId);
  const selectedTemplate = useTemplateQuery(selected?.id ?? 0);
  // 「ドメインを編集」は新しいタブで開くので、戻ったときに取り直す
  const domain = useDomainQuery(domainId, { refetchOnWindowFocus: true });
  const { isLoading: perspectivesLoading } = usePerspectiveOptionsQuery(domainId);
  // 取得の前後で分類の並びが変わり、押そうとした行が動かないよう、取得してから一覧を出す。
  // 診断観点の取得に失敗したときは、分類の順を使わずに並べる（原因は QueryCache が記録する）
  const loading = domain.isLoading || perspectivesLoading;
  const categoryOrder = usePerspectiveCategoryOrder(domainId);
  const insertedFields =
    selectedTemplate.data &&
    templateInsertedFields(currentValues, templateToFormValues(selectedTemplate.data));
  const overwritten = insertedFields?.filter((field) => field.overwrites) ?? [];
  const groups = groupByDomainMatch(
    templates,
    domain.data?.attributeIds ?? null,
    search,
    categoryOrder,
  );

  return (
    <ModalDialog
      aria-labelledby={titleId}
      size="lg"
      onDismiss={onClose}
      initialFocus={() => searchRef.current}
    >
      {/* 高さを画面に合わせて固定し、分類の切り替えや検索でボタンを動かさない。一覧が残りの高さを使う */}
      <div className="flex h-[calc(100dvh-4rem)] flex-col">
        <DialogHeader id={titleId} icon={LayoutTemplate}>
          テンプレートから挿入
        </DialogHeader>
        <div className={`${dialogBodyClass} min-h-0 flex-1`}>
          {/* 読み込み中も同じ高さを確保し、取得の完了で下の一覧が動かないようにする */}
          <div className="flex min-h-6 items-center">
            {domain.data ? (
              <DomainAttributesNote domainId={domainId} attributeIds={domain.data.attributeIds} />
            ) : (
              domain.isLoading && <Skeleton className="h-4 w-64" />
            )}
          </div>
          <SearchField
            ref={searchRef}
            label="テンプレートを検索"
            value={search}
            onValueChange={setSearch}
          />
          {domain.error && !domain.data && (
            <ErrorState
              title="ドメインの属性を取得できませんでした。分類を該当・非該当に分けずに表示しています"
              error={domain.error}
              onRetry={() => domain.refetch()}
            />
          )}
          <div className="flex min-h-0 flex-1 flex-col">
            {loading ? (
              <CategoryPanesSkeleton />
            ) : (
              <CategoryPanes
                itemName="テンプレート"
                groups={groups}
                matchedTitle={domain.data ? undefined : "分類"}
                activeKey={activeKey}
                onActiveKeyChange={setActiveKey}
                renderCount={(group) => `${group.items.length}件`}
                listbox
                selectedItemId={selectedId === null ? undefined : String(selectedId)}
                itemsHeaderEnd={
                  <ToolbarSortSelect
                    value={sort}
                    onChange={(event) => setSort(event.target.value as TemplateSort)}
                  >
                    {Object.entries(SORT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </ToolbarSortSelect>
                }
                renderItems={(group) =>
                  sortTemplates(group.items, sort).map((template) => {
                    const isSelected = template.id === selectedId;
                    return (
                      <PaneItem key={template.id} tabStopId={String(template.id)}>
                        {/* biome-ignore lint/a11y/useFocusableInteractive: tabIndex は PaneItem（RovingFocusGroup）が付ける */}
                        <li
                          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: li には option のロールを付けられる（ARIA in HTML）。一覧（ul）が listbox になる
                          role="option"
                          aria-selected={isSelected}
                          // 矢印キーで移った行も選ぶ（選択はフォーカスに付いていく）
                          onFocus={() => setSelectedId(template.id)}
                          onClick={() => setSelectedId(template.id)}
                          onDoubleClick={() => onSelect(template.id)}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter") return;
                            event.preventDefault();
                            onSelect(template.id);
                          }}
                          className={`selection-bar-start flex cursor-pointer items-center gap-3 px-2 py-1.5 text-sm text-text-primary hover:bg-row-hover aria-selected:selection-bar-on aria-selected:bg-selected ${insetFocusRingClass}`}
                        >
                          <FindingRiskBadge item={template} className="w-16 shrink-0" />
                          <span className="min-w-0 flex-1 wrap-anywhere">
                            {templateDisplayTitle(template.label)}
                          </span>
                          <AttributeBadges ids={template.attributeIds} />
                        </li>
                      </PaneItem>
                    );
                  })
                }
              />
            )}
          </div>
        </div>
        <DialogFooter
          start={
            selected && (
              // 挿入する項目は読み上げ用の一覧で示し、見た目だけの件数と上書きの欄は読ませない
              <div className="flex min-w-0 items-center gap-3 text-sm text-text-secondary">
                <span id={selectedNameId} className="truncate">
                  {templateDisplayTitle(selected.label)}
                </span>
                {insertedFields ? (
                  <>
                    <span
                      id={insertedFieldsId}
                      aria-hidden="true"
                      className="shrink-0 text-text-primary"
                    >
                      {insertedFields.length}項目を挿入
                    </span>
                    <ul id={insertedListId} aria-labelledby={insertedFieldsId} className="sr-only">
                      {insertedFields.map((field) => (
                        <li key={field.label}>
                          {field.label}
                          {field.overwrites && "（上書き）"}
                        </li>
                      ))}
                    </ul>
                    {overwritten.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="flex min-w-0 items-center gap-1.5 text-text-primary"
                      >
                        <OverwriteBadge />
                        <span className="truncate">
                          {overwritten.map((field) => field.label).join("、")}
                        </span>
                      </span>
                    )}
                  </>
                ) : selectedTemplate.error ? (
                  <>
                    <span role="alert" className="min-w-0 flex-1 text-danger-text wrap-anywhere">
                      テンプレートの内容を取得できませんでした:{" "}
                      {describeError(selectedTemplate.error)}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      outline
                      icon={ActionIcons.reload}
                      pending={selectedTemplate.isFetching}
                      // 取得できるとこのボタンは消えるので、フォーカスを挿入のボタンへ移す
                      onClick={async (event) => {
                        const retry = event.currentTarget;
                        const result = await selectedTemplate.refetch();
                        // 待つ間にユーザーが別の場所へ移っていれば、その位置を保つ
                        const active = document.activeElement;
                        if (result.data && (active === retry || active === document.body)) {
                          insertRef.current?.focus();
                        }
                      }}
                    >
                      再試行
                    </Button>
                  </>
                ) : (
                  selectedTemplate.isPending && <Skeleton className="h-4 w-32 shrink-0" />
                )}
              </div>
            )
          }
        >
          <DialogCancelButton onClick={onClose} />
          <Button
            ref={insertRef}
            variant="primary"
            icon={ActionIcons.insert}
            disabledReason={selected ? undefined : "テンプレートを選んでください"}
            // 選んだ行が検索や分類の切り替えで見えなくなっても、挿入するテンプレートを読み上げる
            aria-describedby={selected ? `${selectedNameId} ${insertedListId}` : undefined}
            onClick={() => selected && onSelect(selected.id)}
          >
            挿入
          </Button>
        </DialogFooter>
      </div>
    </ModalDialog>
  );
};
