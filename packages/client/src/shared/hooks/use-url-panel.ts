import {
  type inferParserType,
  parseAsInteger,
  type UseQueryStatesKeysMap,
  useQueryStates,
} from "nuqs";
import { useOptimisticSearchParams } from "nuqs/adapters/react-router/v7";
import { useCallback, useMemo } from "react";

/**
 * URL のクエリ（`?test=ID` や `?endpoint=ID&role=ID`）に持つ、id で開くパネルの開閉。
 * すべてのキーが正の整数のときだけ開き、片方だけや 0・負の数では開かない（取得もしない）。
 * 複数のキーは1回で書き換え、開くときも閉じるときも履歴に1件だけ積む（戻る操作で直前の状態に戻る）。
 * optional は開閉に関わらない追加のキー（無ければ null）で、開くときに省略すると URL から消す。
 * params と optional は描画ごとに作り直さないよう、モジュールの定数を渡す。
 *
 * @example
 * const CELL_PARAMS = ["endpoint", "role"] as const;
 * const CELL_OPTIONAL = { target: parseAsStringLiteral(["OTHER"]) };
 * const panel = useUrlPanel(CELL_PARAMS, CELL_OPTIONAL);
 * <button onClick={() => panel.open({ endpoint: 1, role: 2, target: "OTHER" })} />
 * {panel.values !== null && <SidePanel onClose={panel.close}>…</SidePanel>}
 */
export function useUrlPanel<
  const K extends string,
  O extends UseQueryStatesKeysMap = Record<never, never>,
>(params: readonly K[], optional?: O) {
  const parsers = useMemo(
    () => ({
      ...(Object.fromEntries(params.map((param) => [param, parseAsInteger])) as Record<
        string,
        typeof parseAsInteger
      >),
      ...optional,
    }),
    [params, optional],
  );
  const [raw, setValues] = useQueryStates(parsers, { history: "push" });
  const valid = params.every((param) => {
    const value = raw[param];
    return typeof value === "number" && value > 0;
  });
  return {
    values: valid ? (raw as Record<K, number> & inferParserType<O>) : null,
    open: useCallback(
      (
        next: Record<K, number> & Partial<inferParserType<O>>,
        /** 開いているパネルの URL を直すときは、履歴を積まずに置き換える */
        history: "push" | "replace" = "push",
      ) =>
        setValues(
          {
            ...(Object.fromEntries(
              Object.keys(optional ?? {}).map((key) => [key, null]),
            ) as object),
            ...next,
          },
          { history },
        ),
      [setValues, optional],
    ),
    close: useCallback(() => setValues(null), [setValues]),
  };
}

/**
 * 今の URL のクエリ（検索の条件やページ）を保ったまま `?param=ID` を付けたリンク先。
 * パネルを開くリンクを href にしておくと、中ボタンのクリックや新しいタブでも開ける。
 * nuqs は条件を変えるとき history を直接書き換え、react-router の useLocation には伝わらないので、nuqs の見ているクエリから作る
 *
 * @example
 * const panelHref = usePanelHref("finding");
 * <Link to={panelHref(finding.id)}>{finding.title}</Link>
 */
export function usePanelHref(param: string) {
  const searchParams = useOptimisticSearchParams();
  return useCallback(
    (id: number) => {
      const params = new URLSearchParams(searchParams);
      params.set(param, String(id));
      return { search: `?${params}` };
    },
    [searchParams, param],
  );
}
