import { useMemo, useState } from "react";

/** 「並べ直す」ボタンを押せないとき（stale でないとき）の理由 */
export const RESORT_UNNEEDED_REASON = "表はすでに今の並び順になっています";

/**
 * 行の並びを、key が変わったとき（並び順・検索の条件の変更、読み込みの完了）だけ sorted に合わせる。
 * 値の変更では行が動かないので、キー操作で続けて値を変えられる。
 * sorted は今の値で並べた行（null は元の順）。stale は表示している行（isShown）の順が sorted と違うことで、
 * refresh で合わせる。
 * 合わせた後に増えた行は元の順で後ろに置く。
 */
export function useFrozenOrder<T extends { id: number }>(
  items: readonly T[],
  sorted: readonly T[] | null,
  key: string,
  isShown: (item: T) => boolean = () => true,
) {
  const idsOf = (rows: readonly T[] | null) => rows?.map((row) => row.id) ?? null;
  const [frozen, setFrozen] = useState(() => ({ key, ids: idsOf(sorted) }));
  // 描画中に合わせ直す（effect で合わせると、古い並びの描画を1回挟む）
  if (frozen.key !== key) setFrozen({ key, ids: idsOf(sorted) });

  const ordered = useMemo(() => {
    const { ids } = frozen;
    if (!ids) return [...items];
    const position = new Map(ids.map((id, index) => [id, index]));
    const positionOf = (item: T) => position.get(item.id) ?? ids.length;
    return [...items].sort((a, b) => positionOf(a) - positionOf(b));
  }, [items, frozen]);

  const stale = useMemo(() => {
    if (!sorted) return false;
    const shownSorted = sorted.filter(isShown);
    return ordered.filter(isShown).some((item, index) => item.id !== shownSorted[index]?.id);
  }, [ordered, sorted, isShown]);
  const refresh = () => setFrozen({ key, ids: idsOf(sorted) });
  return { ordered, stale, refresh };
}

/** 件数の組（重要なものから）が大きい順に並べる。足りない件数は 0 として比べ、同じなら元の順 */
export function sortByCountsDesc<T>(
  items: readonly T[],
  countsOf: (item: T) => readonly number[],
): T[] {
  return items
    .map((item) => ({ item, counts: countsOf(item) }))
    .sort((a, b) => {
      const length = Math.max(a.counts.length, b.counts.length);
      for (let i = 0; i < length; i++) {
        const diff = (b.counts[i] ?? 0) - (a.counts[i] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    })
    .map(({ item }) => item);
}
