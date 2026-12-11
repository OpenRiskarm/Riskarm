import {
  DEFAULT_PAGE_SIZE,
  pageSizeOptions,
  type SortOrder,
  sortOrderValues,
} from "@riskarm/shared";
import {
  parseAsInteger,
  parseAsNumberLiteral,
  parseAsString,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs";
import { useMemo, useState } from "react";

export type PageSize = (typeof pageSizeOptions)[number];

const PAGE_SIZE_STORAGE_KEY = "riskarm:pageSize";

function readStoredPageSize(): PageSize {
  const stored = Number(localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
  return (pageSizeOptions as readonly number[]).includes(stored)
    ? (stored as PageSize)
    : DEFAULT_PAGE_SIZE;
}

/**
 * 一覧 API に送るクエリ。q と列の検索の値は空のときは送らない。
 * q は以前の自由入力の検索語で、古い URL に残っていれば送る（画面からは入力しない）
 */
export interface ListParams<K extends string = string, F extends string = string> {
  page: number;
  pageSize: PageSize;
  sort: K;
  order: SortOrder;
  q?: string;
  /** 表の列ごとの検索の値。キーはサーバーのクエリ名と同じ */
  filters?: Partial<Record<F, string>>;
}

/** 表の列の検索欄に渡す値と変更 */
export interface ListFilterBinding {
  value: string;
  onChange: (value: string) => void;
}

/**
 * 候補を出す検索欄に渡す値と変更。value・onChange は入力した文字（部分一致）、
 * selectedId・onSelect は候補から選んだ id（完全一致）。片方を変えるともう片方は空にする
 */
export interface ListComboboxFilterBinding extends ListFilterBinding {
  selectedId: string;
  onSelect: (id: string) => void;
}

export interface ListState<K extends string = string, F extends string = string> {
  params: ListParams<K, F>;
  setPage: (page: number) => void;
  setPageSize: (pageSize: PageSize) => void;
  setSort: (sort: K, order: SortOrder) => void;
  setQuery: (q: string) => void;
  /** 検索欄に `{ ...list.filter("title") }` の形で渡す */
  filter: (key: F) => ListFilterBinding;
  /** 候補を出す検索欄に `{ ...list.comboboxFilter("assignee", "assigneeId") }` の形で渡す */
  comboboxFilter: (textKey: F, idKey: F) => ListComboboxFilterBinding;
}

const NO_FILTER_KEYS: readonly never[] = [];

/**
 * 一覧のページ・件数・ソート・検索語・列ごとの検索の値を URL のクエリに持つ。
 * 検索の値のキーは、サーバーのクエリ名をそのまま URL の名前にする。
 * 件数は URL に無ければ前回選んだ値（localStorage）を使う。
 * ソート・件数・検索語・列の検索の値を変えたら1ページ目に戻す。
 *
 * @example
 * const list = useListParams(templateSortKeys, { sort: "title", order: "asc" }, ["title", "riskLevel"]);
 * <DataTable columnFilters={{ title: { kind: "text", label: "タイトル", ...list.filter("title") } }} />
 */
export function useListParams<const K extends string, const F extends string = never>(
  sortKeys: readonly K[],
  defaultSort: { sort: K; order: SortOrder },
  filterKeys: readonly F[] = NO_FILTER_KEYS,
): ListState<K, F> {
  const parsers = useMemo(
    () => ({
      page: parseAsInteger.withDefault(1),
      pageSize: parseAsNumberLiteral(pageSizeOptions),
      sort: parseAsStringLiteral(sortKeys).withDefault(defaultSort.sort),
      order: parseAsStringLiteral(sortOrderValues).withDefault(defaultSort.order),
      q: parseAsString.withDefault(""),
      ...Object.fromEntries(filterKeys.map((key) => [key, parseAsString.withDefault("")])),
    }),
    [sortKeys, defaultSort.sort, defaultSort.order, filterKeys],
  );
  const [state, setState] = useQueryStates(parsers);
  const values = state as unknown as Record<string, string>;

  // 件数を選び直すまでは同じ値を使う（描画のたびに localStorage を読まない）
  const storedPageSize = useMemo(readStoredPageSize, []);

  // 検索欄の遅延や effect の依存に使うので、setter は描画をまたいで同じ関数にする
  const setters = useMemo(
    () => ({
      setPage: (page: number) => setState({ page: page > 1 ? page : null }),
      setPageSize: (pageSize: PageSize) => {
        localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(pageSize));
        setState({ pageSize, page: null });
      },
      setSort: (sort: K, order: SortOrder) => setState({ sort, order, page: null }),
      setQuery: (q: string) => setState({ q: q || null, page: null }),
    }),
    [setState],
  );

  const filters = Object.fromEntries(
    filterKeys.flatMap((key) => (values[key] ? [[key, values[key]]] : [])),
  ) as Partial<Record<F, string>>;

  return {
    params: {
      page: Math.max(1, state.page),
      pageSize: state.pageSize ?? storedPageSize,
      sort: state.sort as K,
      order: state.order,
      q: state.q || undefined,
      filters,
    },
    ...setters,
    filter: (key: F) => ({
      value: values[key] ?? "",
      onChange: (value: string) =>
        setState({ [key]: value || null, page: null } as Parameters<typeof setState>[0]),
    }),
    comboboxFilter: (textKey: F, idKey: F) => ({
      value: values[textKey] ?? "",
      selectedId: values[idKey] ?? "",
      onChange: (text: string) =>
        setState({ [textKey]: text || null, [idKey]: null, page: null } as Parameters<
          typeof setState
        >[0]),
      onSelect: (id: string) =>
        setState({ [textKey]: null, [idKey]: id || null, page: null } as Parameters<
          typeof setState
        >[0]),
    }),
  };
}

/** 一覧 API のクエリ文字列。一覧ごとの条件は extra で渡す（undefined は送らない） */
export function toListSearch(
  params: ListParams,
  extra: Record<string, string | number | undefined> = {},
): string {
  const { filters, ...rest } = params;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...rest, ...filters, ...extra })) {
    if (value !== undefined) search.set(key, String(value));
  }
  return search.toString();
}

/**
 * URL に持たない一覧の状態（インポートのプレビューなど、画面を離れたら捨てる一覧）。
 * 並べ替えは呼び出し側が params.sort で手元の配列に行う。sort が空のときは元の順。
 */
export function useLocalListParams(): ListState<string> & { reset: () => void } {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [sorting, setSorting] = useState<{ sort: string; order: SortOrder }>(UNSORTED);
  const setters = useMemo(
    () => ({
      setPage: (next: number) => setPage(Math.max(1, next)),
      setPageSize: (next: PageSize) => {
        localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(next));
        setPageSize(next);
        setPage(1);
      },
      setSort: (sort: string, order: SortOrder) => {
        setSorting({ sort, order });
        setPage(1);
      },
      setQuery: () => {},
      filter: () => ({ value: "", onChange: () => {} }),
      comboboxFilter: () => ({ value: "", selectedId: "", onChange: () => {}, onSelect: () => {} }),
      reset: () => {
        setPage(1);
        setSorting(UNSORTED);
      },
    }),
    [],
  );
  return { params: { page, pageSize, ...sorting }, ...setters };
}

const UNSORTED = { sort: "", order: "asc" } as const;

/** 手元の配列を DataTable に渡すための、1ページ分の応答の形 */
export function localPage<T>(items: readonly T[], params: ListParams) {
  const start = (params.page - 1) * params.pageSize;
  return {
    data: {
      items: items.slice(start, start + params.pageSize),
      total: items.length,
      page: params.page,
      pageSize: params.pageSize,
    },
    error: null,
    isPending: false,
    isFetching: false,
    refetch: () => {},
  };
}
