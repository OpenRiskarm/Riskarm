import type { RevisionListItem, RevisionListResponse } from "@riskarm/shared";
import { ArrowRight } from "lucide-react";
import { parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useOptimisticSearchParams } from "nuqs/adapters/react-router/v7";
import type React from "react";
import { useRef } from "react";
import { Link } from "react-router";
import { formatDateTime } from "../../utils/date";
import { ActionIcons } from "../action-icons";
import { Button } from "../button";
import { DateTimeText } from "../date-time-text";
import { DetailSection, emptyValue } from "../detail-section";
import { EmptyState } from "../empty-state";
import { ErrorState } from "../error-state";
import { CompactSelect } from "../field";
import { SegmentedControl } from "../segmented-control";
import { Skeleton, SkeletonBlock } from "../skeleton";
import { insetFocusRingClass, mainWithAsideClass, scrollingAsideColumnClass } from "../styles";
import { Switch } from "../switch";
import { TableToolbar, ToolbarGroup, ToolbarGroups } from "../table";
import {
  type DiffListItem,
  fieldChanged,
  fieldText,
  listDifference,
  type RevisionField,
} from "./revision-fields";
import { useRevisionListQuery, useRevisionQuery } from "./revision-queries";
import { TextDiff } from "./text-diff";

const VIEW_OPTIONS = [
  { value: "all", label: "すべて" },
  { value: "content", label: "内容の変更のみ" },
] as const;

const SEARCH_PARAMS = {
  from: parseAsInteger,
  to: parseAsInteger,
  view: parseAsStringLiteral(["content"]),
  unchanged: parseAsStringLiteral(["show"]),
};

interface RevisionHistoryProps<S> {
  /** 対象の API（/api/findings/1） */
  apiPath: string;
  fields: readonly RevisionField<S>[];
  /** 渡すと、これらの項目だけが変わったバージョンを除いて一覧できる（Finding の進捗・担当者・削除） */
  workflowFields?: readonly string[];
  /** 比較先のバージョンの内容で編集する操作。laterChanges はそのバージョンより後のバージョンで変わった項目のキー */
  restoreActions?: (version: number, laterChanges: ReadonlySet<string>) => React.ReactNode;
}

/** 一覧の中だけをスクロールして項目を見せる。scrollIntoView は画面全体もスクロールし、比較の操作が画面の外に出る */
const scrollIntoAside = (element: HTMLElement | null) => {
  const aside = element?.closest("aside");
  if (!element || !aside) return;
  const item = element.getBoundingClientRect();
  const box = aside.getBoundingClientRect();
  // 画面の上の方では、一覧の下端が画面の外にある
  const bottom = Math.min(box.bottom, window.innerHeight);
  if (item.top < box.top) aside.scrollTop -= box.top - item.top;
  else if (item.bottom > bottom) aside.scrollTop += item.bottom - bottom;
};

/** バージョンを作ったユーザー。削除されたユーザーと、記録を始める前のバージョンは分けて示す */
function authorOf(item: RevisionListItem | undefined) {
  if (!item) return "";
  return item.user?.username ?? "削除されたユーザー";
}

/**
 * 更新履歴。右にバージョンの一覧、左に 2 つのバージョンの差分を並べる。バージョンを選ぶと直前のバージョンと比べ、比較元・比較先は選択で変えられる。
 * 選んだバージョンと表示の切り替えは URL に残す
 */
export function RevisionHistory<S>({
  apiPath,
  fields,
  workflowFields,
  restoreActions,
}: RevisionHistoryProps<S>) {
  const listQuery = useRevisionListQuery(apiPath);
  const [params, setParams] = useQueryStates(SEARCH_PARAMS);
  const searchParams = useOptimisticSearchParams();
  const asideRef = useRef<HTMLElement>(null);

  if (listQuery.isLoading) {
    // 読み込んだ後と同じく、右にバージョンの一覧の列を置く
    return (
      <div className={mainWithAsideClass}>
        <SkeletonBlock label="更新履歴を読み込み中" />
        <div aria-hidden="true" className={scrollingAsideColumnClass}>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-14 w-full" />
          ))}
        </div>
      </div>
    );
  }
  if (!listQuery.data) {
    return (
      <ErrorState
        error={listQuery.error}
        title="更新履歴を読み込めませんでした"
        onRetry={() => listQuery.refetch()}
        retrying={listQuery.isFetching}
        pageTitle={false}
      />
    );
  }

  const list = listQuery.data;
  if (list.items.length === 0) {
    return <EmptyState message="更新履歴はまだありません。" />;
  }

  const workflow = new Set(workflowFields);
  const changesContent = (item: RevisionListItem) =>
    item.changedFields.some((key) => !workflow.has(key));
  const contentOnly = workflowFields !== undefined && params.view === "content";
  const visibleItems = contentOnly ? list.items.filter(changesContent) : list.items;
  // 内容の変更のみでは、飛ばしたバージョンの進捗・担当の変更も比べない
  const comparedFields = contentOnly ? fields.filter((field) => !workflow.has(field.key)) : fields;
  // 比較先は一覧に出しているバージョン（最も古いバージョンは比べる相手が無い）。比較元は記録のあるすべてのバージョン
  const toVersions = visibleItems.map((item) => item.version);
  const allVersions = [...list.items.map((item) => item.version), list.oldestVersion];
  // 内容の変更のみの表示で隠れたバージョンは、それより前で最も近いバージョンにする（前に無ければ後で最も近いバージョン）
  const requestedTo = params.to;
  const to =
    requestedTo === null
      ? toVersions[0]
      : (toVersions.find((version) => version <= requestedTo) ??
        toVersions.findLast((version) => version > requestedTo));
  // 直前のバージョンは、表示している一覧で 1 つ前のもの（内容の変更のみでは、間の進捗のバージョンを飛ばす）
  const older = [...visibleItems.map((item) => item.version), list.oldestVersion].filter(
    (version) => to !== undefined && version < to,
  );
  const previous = older.length > 0 ? Math.max(...older) : undefined;
  // 比較元は比較先より前のバージョンだけを選べる
  const fromVersions = allVersions.filter((version) => to !== undefined && version < to);
  // 比較先が内容の変更のみの表示で隠れて選び直したら、前の比較先に合わせて選んだ比較元は使わない
  const toKept = params.to === null || params.to === to;
  const from =
    toKept && params.from !== null && fromVersions.includes(params.from) ? params.from : previous;
  const fieldLabel = new Map(fields.map((field) => [field.key, field.label]));
  const selectHref = (version: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("to", String(version));
    next.delete("from");
    return { search: `?${next}` };
  };

  return (
    <div className={mainWithAsideClass}>
      <div className="flex min-w-0 flex-col gap-3">
        <TableToolbar
          start={
            to !== undefined &&
            from !== undefined && (
              <ToolbarGroups>
                <ToolbarGroup>
                  <VersionSelect
                    label="比較元"
                    value={from}
                    versions={fromVersions}
                    // 選び直した比較先も URL に残し、URL の比較先と表示が一致するようにする
                    onChange={(version) => setParams({ from: version, to })}
                  />
                  <ArrowRight aria-hidden="true" className="size-4 text-text-secondary" />
                  <VersionSelect
                    label="比較先"
                    value={to}
                    versions={toVersions}
                    // 比較元が新しい比較先より後になるなら、直前のバージョンに戻す
                    onChange={(version) =>
                      setParams({ to: version, from: from < version ? from : null })
                    }
                  />
                </ToolbarGroup>
                {restoreActions && (
                  <ToolbarGroup>
                    {restoreActions(
                      to,
                      new Set(
                        list.items
                          .filter((item) => item.version > to)
                          .flatMap((item) => item.changedFields),
                      ),
                    )}
                  </ToolbarGroup>
                )}
              </ToolbarGroups>
            )
          }
          end={
            <Switch
              label="変更のない部分も表示"
              checked={params.unchanged === "show"}
              onCheckedChange={(checked) => setParams({ unchanged: checked ? "show" : null })}
            />
          }
        />
        {to === undefined || from === undefined ? (
          <EmptyState
            message="内容の変更はありません。"
            action={
              <Button
                variant="secondary"
                size="sm"
                outline
                icon={ActionIcons.close}
                onClick={() => {
                  // 押したボタンは空の表示ごと消えるので、切り替えの「すべて」（最初の項目）へフォーカスを移す
                  asideRef.current?.querySelector<HTMLElement>('[role="radio"]')?.focus();
                  void setParams({ view: null });
                }}
              >
                条件を解除
              </Button>
            }
          />
        ) : (
          <RevisionComparison
            apiPath={apiPath}
            fields={comparedFields}
            from={from}
            to={to}
            list={list}
            showUnchanged={params.unchanged === "show"}
          />
        )}
      </div>

      <aside ref={asideRef} aria-label="バージョンの一覧" className={scrollingAsideColumnClass}>
        {workflowFields && (
          <SegmentedControl
            aria-label="一覧に出すバージョン"
            value={contentOnly ? "content" : "all"}
            // 見ている比較先を残し、比較元は切り替えた一覧の直前のバージョンにする
            onChange={(value) =>
              setParams({
                view: value === "content" ? "content" : null,
                to: to ?? null,
                from: null,
              })
            }
            options={VIEW_OPTIONS}
          />
        )}
        <ol className="flex flex-col">
          {visibleItems.map((item) => (
            <li key={item.version}>
              <Link
                to={selectHref(item.version)}
                aria-current={item.version === to ? "true" : undefined}
                // 一覧は独立してスクロールするので、選んだバージョンを一覧の見える所に出す
                ref={item.version === to ? scrollIntoAside : undefined}
                className={`selection-bar-start flex flex-col gap-0.5 px-3 py-2 text-sm transition-colors duration-fast hover:bg-row-hover ${insetFocusRingClass} aria-[current=true]:selection-bar-on aria-[current=true]:bg-selected`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium tabular-nums text-text-primary">
                    v{item.version}
                  </span>
                  <span className="text-xs text-text-secondary">
                    <DateTimeText value={item.createdAt} />
                  </span>
                </span>
                <span className="truncate text-text-primary" title={authorOf(item)}>
                  {authorOf(item)}
                </span>
                <span className="text-xs text-text-secondary">
                  {item.changedFields.map((key) => fieldLabel.get(key) ?? key).join("、")}
                </span>
              </Link>
            </li>
          ))}
          <li className="flex flex-col gap-0.5 px-3 py-2 text-sm text-text-secondary">
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-medium tabular-nums">v{list.oldestVersion}</span>
              {list.oldestVersion === 1 && list.createdAt && (
                <span className="text-xs">
                  <DateTimeText value={list.createdAt} />
                </span>
              )}
            </span>
            <span>{list.oldestVersion === 1 ? "作成" : "記録を始める前のバージョン"}</span>
          </li>
        </ol>
      </aside>
    </div>
  );
}

const VersionSelect: React.FC<{
  label: string;
  value: number;
  versions: readonly number[];
  onChange: (version: number) => void;
}> = ({ label, value, versions, onChange }) => (
  <CompactSelect
    aria-label={label}
    value={value}
    onChange={(event) => onChange(Number(event.target.value))}
  >
    {versions.map((version) => (
      <option key={version} value={version}>
        {label} v{version}
      </option>
    ))}
  </CompactSelect>
);

interface RevisionComparisonProps<S> {
  apiPath: string;
  fields: readonly RevisionField<S>[];
  from: number;
  to: number;
  list: RevisionListResponse;
  showUnchanged: boolean;
}

/** 2 つのバージョンの差分。項目ごとに、変更前を左、変更後を右に並べる */
function RevisionComparison<S>({
  apiPath,
  fields,
  from,
  to,
  list,
  showUnchanged,
}: RevisionComparisonProps<S>) {
  const beforeQuery = useRevisionQuery<S>(apiPath, from);
  const afterQuery = useRevisionQuery<S>(apiPath, to);
  // 読み込めた内容があれば、取り直しに失敗しても内容を残す
  const failed = [beforeQuery, afterQuery].filter((query) => query.error && !query.data);

  if (failed.length > 0) {
    return (
      <ErrorState
        error={failed[0]?.error}
        title="バージョンの内容を読み込めませんでした"
        onRetry={() => {
          for (const query of failed) void query.refetch();
        }}
        retrying={failed.some((query) => query.isFetching)}
        pageTitle={false}
      />
    );
  }
  if (!beforeQuery.data || !afterQuery.data) {
    return <SkeletonBlock rows={6} label="バージョンの内容を読み込み中" />;
  }

  const before = beforeQuery.data.snapshot;
  const after = afterQuery.data.snapshot;
  const shown = fields
    .map((field) => ({ field, changed: fieldChanged(field, before, after) }))
    .filter(({ changed }) => changed || showUnchanged);
  const heading = (version: number, side: string) => {
    const item = list.items.find((entry) => entry.version === version);
    const when = item?.createdAt ?? (version === 1 ? list.createdAt : null);
    return (
      <p className="flex flex-wrap items-baseline gap-x-3 px-3 py-2 text-sm">
        <span className="font-medium tabular-nums text-text-primary">v{version}</span>
        <span className="sr-only">（{side}）</span>
        <span className="text-text-secondary">{authorOf(item)}</span>
        {when && <span className="text-text-secondary tabular-nums">{formatDateTime(when)}</span>}
      </p>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-border bg-surface">
        {heading(from, "変更前")}
        {heading(to, "変更後")}
      </div>
      {shown.length === 0 ? (
        <EmptyState message="変更された項目はありません。" />
      ) : (
        shown.map(({ field, changed }) => (
          <DetailSection key={field.key} title={field.label}>
            <FieldDiff
              field={field}
              before={before}
              after={after}
              changed={changed}
              collapseUnchanged={!showUnchanged}
            />
            {!changed && <span className="sr-only">変更なし</span>}
          </DetailSection>
        ))
      )}
    </div>
  );
}

function FieldDiff<S>({
  field,
  before,
  after,
  changed,
  collapseUnchanged,
}: {
  field: RevisionField<S>;
  before: S;
  after: S;
  changed: boolean;
  /** 変更のない行を折りたたむ。折りたたんだ行はマウスでしか開けないので、切り替えでも全体を出せるようにする */
  collapseUnchanged: boolean;
}) {
  const valueGrid = (beforeValue: React.ReactNode, afterValue: React.ReactNode) => (
    <div className="grid grid-cols-2 border border-border text-sm">
      <DiffCell side="before" changed={changed}>
        {beforeValue}
      </DiffCell>
      <DiffCell side="after" changed={changed}>
        {afterValue}
      </DiffCell>
    </div>
  );
  if (field.kind === "text") {
    const beforeText = fieldText(field, before);
    const afterText = fieldText(field, after);
    // どちらも空の文章は、空の枠を並べずに他の項目と同じく「-」で示す
    if (!beforeText && !afterText) return valueGrid(emptyValue, emptyValue);
    return (
      <TextDiff
        before={beforeText}
        after={afterText}
        label={field.label}
        collapseUnchanged={collapseUnchanged}
      />
    );
  }
  if (field.kind === "value") {
    return valueGrid(field.render(before), field.render(after));
  }
  const beforeItems = field.items(before);
  const afterItems = field.items(after);
  const removed = listDifference(beforeItems, afterItems);
  const added = listDifference(afterItems, beforeItems);
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-2 border border-border text-sm">
        <DiffList side="before" items={beforeItems} marked={removed} />
        <DiffList side="after" items={afterItems} marked={added} />
      </div>
      {changed && removed.size === 0 && added.size === 0 && (
        <p className="text-xs text-text-secondary">並び順の変更</p>
      )}
    </div>
  );
}

const SIDES = {
  before: {
    mark: "−",
    label: "変更前",
    itemLabel: "削除",
    tone: "bg-diff-deleted",
    markTone: "text-danger-text",
  },
  after: {
    mark: "+",
    label: "変更後",
    itemLabel: "追加",
    tone: "bg-diff-inserted",
    markTone: "text-success-text",
  },
} as const;

/** 変わった値・項目の行。色に加えて行頭の記号で示し、読み上げでは label を読む */
const DiffMark: React.FC<{ side: keyof typeof SIDES; label: string }> = ({ side, label }) => (
  <>
    <span aria-hidden="true" className={`w-4 shrink-0 text-center ${SIDES[side].markTone}`}>
      {SIDES[side].mark}
    </span>
    <span className="sr-only">{label}: </span>
  </>
);

const DiffCell: React.FC<{
  side: keyof typeof SIDES;
  changed: boolean;
  children: React.ReactNode;
}> = ({ side, changed, children }) => (
  <div
    className={`flex min-w-0 items-start gap-1 px-2 py-2 wrap-anywhere ${side === "after" ? "border-l border-border" : ""} ${changed ? SIDES[side].tone : ""}`}
  >
    {changed ? (
      <DiffMark side={side} label={SIDES[side].label} />
    ) : (
      <span aria-hidden="true" className="w-4 shrink-0" />
    )}
    <div className="min-w-0">{children}</div>
  </div>
);

const DiffList: React.FC<{
  side: keyof typeof SIDES;
  items: readonly DiffListItem[];
  marked: ReadonlySet<string>;
}> = ({ side, items, marked }) => (
  <div className={`min-w-0 py-1 ${side === "after" ? "border-l border-border" : ""}`}>
    {items.length === 0 ? (
      <div className="px-2 py-1 pl-7">{emptyValue}</div>
    ) : (
      // 列の名前で変更前・変更後を、記号の付いた項目は削除・追加と読む
      <ul aria-label={SIDES[side].label} className="flex flex-col">
        {items.map((item) => (
          <li
            key={item.key}
            className={`flex min-w-0 items-start gap-1 px-2 py-1 wrap-anywhere ${marked.has(item.key) ? SIDES[side].tone : ""}`}
          >
            {marked.has(item.key) ? (
              <DiffMark side={side} label={SIDES[side].itemLabel} />
            ) : (
              <span aria-hidden="true" className="w-4 shrink-0" />
            )}
            <span className="min-w-0">{item.label}</span>
          </li>
        ))}
      </ul>
    )}
  </div>
);
