import type React from "react";
import { useCallback } from "react";
import { ErrorState } from "../../../shared/components/error-state";
import { type PanelSiblings, SidePanel } from "../../../shared/components/side-panel";
import { Skeleton } from "../../../shared/components/skeleton";
import { domainPaths } from "../../../shared/domain-outlet";
import { useUrlPanel } from "../../../shared/hooks/use-url-panel";
import { targetLabel } from "../test-item-target";
import { useTestItemQuery } from "../use-test-items";
import { TestItemEditor } from "./test-item-editor";

/** 開いている診断項目の id を URL の `?test=ID` に持つ */
export const TEST_PANEL_PARAM = "test";

const TEST_PANEL_PARAMS = [TEST_PANEL_PARAM] as const;

/** 開いている診断項目のパネル（`?test=ID`） */
export function useTestPanel() {
  const { values, open, close } = useUrlPanel(TEST_PANEL_PARAMS);
  return {
    id: values?.test ?? null,
    open: useCallback((testItemId: number) => open({ test: testItemId }), [open]),
    close,
  };
}

interface TestItemPanelProps {
  /** ドメインの画面で開くときのドメイン。別のドメインの項目は扱わない。担当診断項目などドメインをまたぐ一覧では省略する */
  domainId?: number;
  testItemId: number;
  readOnly: boolean;
  onClose: () => void;
  /** 閉じた後のフォーカスの戻り先。null を返すか省略すると、該当項目のセル（マトリクス）へ戻す */
  returnFocusTo?: () => HTMLElement | null;
  /** 一覧（DataTable）から開いたときの前後の項目。マトリクスから開いたときは渡さない */
  siblings?: PanelSiblings;
}

/** マトリクスや一覧の横で、診断項目をその場で編集するパネル */
export const TestItemPanel: React.FC<TestItemPanelProps> = ({
  domainId,
  testItemId,
  readOnly,
  onClose,
  returnFocusTo,
  siblings,
}) => {
  const query = useTestItemQuery(testItemId);
  const item = domainId === undefined || query.data?.domainId === domainId ? query.data : undefined;

  return (
    <SidePanel
      title={item?.perspective.title ?? "診断項目"}
      onClose={onClose}
      siblings={siblings}
      // 同じ診断観点の項目が並ぶので、前後へ移ったときは対象も読み上げる
      itemLabel={item && `${item.perspective.title} ${targetLabel(item)}`}
      // 既定の戻り先はマトリクス用。閉じたら該当項目のセルへ戻し、条件から外れてセルが消えていれば、マトリクスで Tab が入るセルへ戻す
      returnFocusTo={() =>
        returnFocusTo?.() ??
        document.querySelector<HTMLElement>(`[data-test-item-id="${testItemId}"]`) ??
        document.querySelector<HTMLElement>('[role="grid"] [data-grid-cell][tabindex="0"]')
      }
      pageTo={item && domainPaths.testItem(item.domainId, item.id)}
    >
      {!query.data && query.error ? (
        <ErrorState
          title="診断項目を取得できませんでした"
          error={query.error}
          notFoundMessage="診断項目が見つかりません。"
          fullPage={false}
          onRetry={() => query.refetch()}
        />
      ) : query.data && !item ? (
        // 別のドメインの項目は、このドメインの画面では扱わない
        <ErrorState error={null} notFoundMessage="診断項目が見つかりません。" fullPage={false} />
      ) : !item ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <TestItemEditor key={item.id} item={item} readOnly={readOnly} />
      )}
    </SidePanel>
  );
};
