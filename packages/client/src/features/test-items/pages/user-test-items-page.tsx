import type { SortOrder, TestItemListItem } from "@riskarm/shared";
import type React from "react";
import { useParams } from "react-router";
import {
  centerColumnMeta,
  createDataColumnHelper,
  DataTable,
  idCandidates,
  shortColumnClass,
  wideTruncatedColumnMeta,
} from "../../../shared/components/data-table";
import { DateTimeText } from "../../../shared/components/date-time-text";
import { DomainLink } from "../../../shared/components/domain-link";
import { ErrorState } from "../../../shared/components/error-state";
import { PageHeader } from "../../../shared/components/page-header";
import { DetailTitleLink, findPanelLink } from "../../../shared/components/panel-link";
import { panelSiblings } from "../../../shared/components/side-panel";
import { PageSkeleton } from "../../../shared/components/skeleton";
import { fillColumnClass } from "../../../shared/components/styles";
import { ProgressLabel, ResultLabel } from "../../../shared/components/test-status";
import { domainPaths } from "../../../shared/domain-outlet";
import { useListParams } from "../../../shared/hooks/use-list-params";
import { useDomainOptionsQuery } from "../../domains/use-domains";
import { useUserQuery } from "../../users/use-users";
import { TEST_PANEL_PARAM, TestItemPanel, useTestPanel } from "../components/test-item-panel";
import { PROGRESS_OPTIONS, RESULT_OPTIONS } from "../components/test-status";
import { perspectiveColumnMeta, TargetCell, targetText } from "../test-item-target";
import { useUserTestItemsQuery } from "../use-test-items";

const SORT_KEYS = ["progress", "result", "domain", "perspective", "endpoint", "updatedAt"] as const;
// 残っている作業（未着手・診断中）から並べる
const DEFAULT_SORT: { sort: (typeof SORT_KEYS)[number]; order: SortOrder } = {
  sort: "progress",
  order: "asc",
};

const FILTER_KEYS = [
  "domain",
  "domainId",
  "perspective",
  "endpoint",
  "progress",
  "result",
] as const;

const helper = createDataColumnHelper<TestItemListItem>();

/** 列定義。診断観点を押すと詳細ページへ移り、行の余白を押すと一覧の横に診断項目のパネルが開く */
const columns = helper.columns([
  helper.accessor((item) => item.domain.name, {
    id: "domain",
    header: "ドメイン",
    meta: { className: "w-48", truncate: true },
    cell: ({ row: { original: item } }) => <DomainLink domain={item.domain} />,
  }),
  helper.accessor((item) => item.perspective.title, {
    id: "perspective",
    header: "診断観点",
    meta: perspectiveColumnMeta,
    cell: ({ row: { original: item } }) => (
      <DetailTitleLink
        to={domainPaths.testItem(item.domainId, item.id)}
        param={TEST_PANEL_PARAM}
        id={item.id}
      >
        {item.perspective.title}
      </DetailTitleLink>
    ),
  }),
  helper.accessor(targetText, {
    id: "endpoint",
    header: "対象",
    meta: wideTruncatedColumnMeta,
    cell: ({ row: { original: item } }) => <TargetCell item={item} />,
  }),
  helper.accessor("progress", {
    id: "progress",
    header: "進捗",
    meta: centerColumnMeta,
    cell: ({ getValue }) => <ProgressLabel progress={getValue()} />,
  }),
  helper.accessor("result", {
    id: "result",
    header: "結果",
    meta: centerColumnMeta,
    cell: ({ getValue }) => <ResultLabel result={getValue()} />,
  }),
  helper.accessor("updatedAt", {
    id: "updatedAt",
    header: "更新日時",
    // パネルを開いている間は隠し、行を見分ける対象の列の幅を保つ
    meta: { className: shortColumnClass, hideWithPanel: true },
    cell: ({ getValue }) => <DateTimeText value={getValue()} />,
  }),
]);

/** ユーザーが担当する診断項目の一覧 */
export const UserTestItemsPage: React.FC = () => {
  const userId = Number.parseInt(useParams<{ id: string }>().id ?? "", 10);
  const userQuery = useUserQuery(userId);
  const list = useListParams(SORT_KEYS, DEFAULT_SORT, FILTER_KEYS);
  const query = useUserTestItemsQuery(userId, list.params);
  const panel = useTestPanel();
  const domainOptions = useDomainOptionsQuery();

  if (userQuery.isLoading) {
    return <PageSkeleton breadcrumbs={false} />;
  }
  if (userQuery.error || !userQuery.data) {
    return (
      <ErrorState
        error={userQuery.error}
        notFoundMessage="ユーザーが見つかりません。"
        back={{ to: "/domains", label: "ドメインに戻る" }}
      />
    );
  }

  return (
    <div className={fillColumnClass}>
      <PageHeader title={`${userQuery.data.username}の担当診断項目`} />
      <DataTable
        label="担当診断項目"
        columns={columns}
        query={query}
        list={list}
        getRowId={(item) => String(item.id)}
        onRowActivate={(item) => panel.open(item.id)}
        currentRowId={panel.id}
        emptyMessage="担当診断項目はまだありません。"
        errorTitle="担当診断項目の取得に失敗しました"
        columnFilters={{
          domain: {
            kind: "combobox",
            label: "ドメイン",
            ...idCandidates("ドメイン", domainOptions),
            ...list.comboboxFilter("domain", "domainId"),
          },
          perspective: { kind: "text", label: "診断観点", ...list.filter("perspective") },
          endpoint: { kind: "text", label: "対象", ...list.filter("endpoint") },
          progress: {
            kind: "select",
            label: "進捗",
            options: PROGRESS_OPTIONS,
            ...list.filter("progress"),
          },
          result: {
            kind: "select",
            label: "結果",
            options: RESULT_OPTIONS,
            ...list.filter("result"),
          },
        }}
      />
      {panel.id !== null && (
        // 削除済みのドメインの項目は、readOnly によらずエディタが見るだけにする
        <TestItemPanel
          testItemId={panel.id}
          readOnly={false}
          onClose={panel.close}
          returnFocusTo={() => findPanelLink(TEST_PANEL_PARAM, panel.id ?? 0)}
          siblings={panelSiblings(query.data?.items, panel.id, panel.open)}
        />
      )}
    </div>
  );
};
