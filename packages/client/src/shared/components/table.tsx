import { ArrowDownUp } from "lucide-react";
import type React from "react";
import { EmptyState } from "./empty-state";
import { CompactSelect, type CompactSelectProps } from "./field";

/**
 * 表のスクロール容器。右に隠れた列を示す影を表と同じ格子のセルに重ねる。
 * 影を右端に固定する sticky が表の幅の中で効くよう、包む要素の幅を表に合わせる
 * （容器より狭ければ容器の幅に広げ、文章の列は折り返す）。
 * 影は z-10 で後に描くので、sticky で z-10 以下の見出しより上に重なる。
 * relative は、セルの中の絶対配置の要素（sr-only の文など）をこの容器で切り取るため。
 * 無いと包含ブロックが画面全体になり、下の行の sr-only の位置まで文書の高さが伸びる
 */
export const TableScroll: React.FC<React.ComponentProps<"div">> = ({
  children,
  className = "",
  ...props
}) => (
  <div data-table-scroll className={`relative ${className}`} {...props}>
    <div className="grid w-fit min-w-full *:col-start-1 *:row-start-1">
      {children}
      <div aria-hidden="true" className="table-end-shadow" />
    </div>
  </div>
);

/**
 * 罫線はセルの border-b に描く。border-collapse の罫線は表の格子に描かれて sticky の見出しと一緒に動かず、
 * スクロール中に見出しの罫線が消えて、その隙間から行が透けるため
 */
export const Table: React.FC<
  React.ComponentProps<"table"> & {
    /** スクロール容器のスクロールの指定。見出しを固定する表は縦にもスクロールさせる */
    scrollClassName?: string;
  }
> = ({ className = "", scrollClassName = "overflow-x-auto", children, ...props }) => (
  <TableScroll className={`${scrollClassName} border border-border`}>
    <table className={`w-full border-separate border-spacing-0 ${className}`} {...props}>
      {children}
    </table>
  </TableScroll>
);

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className = "",
  ...props
}) => <thead className={`bg-surface-raised ${className}`} {...props} />;

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className = "",
  ...props
}) => <tbody className={`bg-surface [&>tr:last-child>td]:border-b-0 ${className}`} {...props} />;

// チェックした行（aria-selected）とパネルで開いている行（aria-current="true"）は選択中の背景にする。
// 開いている行の左端の帯は DataTable が先頭のセルに描く。行の中にフォーカスがあるときはホバーと同じ背景にする。
// 右端に固定した列（sticky-end-cell）は同じ条件で自分の背景を塗るので、ここを変えるときは index.css も合わせる
export const TableRow: React.FC<
  React.HTMLAttributes<HTMLTableRowElement> & {
    /**
     * 押しても開かない行（削除済みなど）。ホバーの背景を付けない。
     * 文字色とバッジで示す。沈めた背景はライトでホバーの背景と見分けにくいので、背景は変えない。
     * 文字色は TableCell の text-primary より詳細度を上げて指定する
     */
    inactive?: boolean;
    /** 操作の結果を示すため、少しの間だけ強調の背景にする行。ホバーや選択中の背景より優先する */
    highlighted?: boolean;
  }
> = ({ className = "", inactive = false, highlighted = false, ...props }) => (
  <tr
    data-inactive={inactive || undefined}
    data-highlight={highlighted || undefined}
    // data-* の指定は aria-* と hover より後に出力されるので、強調の背景が優先される
    className={`${inactive ? "[&>td]:text-text-secondary" : "hover:bg-row-hover has-focus-visible:bg-row-hover"} aria-selected:bg-selected aria-[current=true]:bg-selected data-highlight:bg-success/15 ${className}`}
    {...props}
  />
);

export const TableHeaderCell: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className = "",
  ...props
}) => (
  <th
    scope="col"
    data-header-cell
    className={`border-b border-border px-3 py-2 text-xs font-medium whitespace-nowrap text-text-secondary ${className}`}
    {...props}
  />
);

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className = "",
  ...props
}) => (
  <td
    className={`border-b border-border px-3 py-2 text-sm text-text-primary ${className}`}
    {...props}
  />
);

/** 行が1件も無いとき、表の幅いっぱいに空状態を出す */
export const TableEmptyRow: React.FC<{
  colSpan: number;
  children: React.ReactNode;
  action?: React.ReactNode;
}> = ({ colSpan, children, action }) => (
  <TableRow>
    <TableCell colSpan={colSpan}>
      <EmptyState message={children} action={action} centered />
    </TableCell>
  </TableRow>
);

/**
 * 表やマトリクスの上に置く1行のツールバー。
 * start には表示の切替・条件の選択・並び順・選択数・一括操作、end には削除済みも表示の Switch・インポート・作成を置く。
 * まとまりの間は ToolbarGroups の間隔か ToolbarDivider で区切る。
 * 置く部品は h-8 にそろえる（Button は size="sm"、SegmentedControl は既定の md、入力欄は compact）。
 * 幅が足りないときは start の中で先に折り返し、それでも収まらなければ end を次の行の右端へ送る
 */
export const TableToolbar: React.FC<{ start?: React.ReactNode; end?: React.ReactNode }> = ({
  start,
  end,
}) => (
  <div className="flex min-h-8 flex-wrap items-center gap-2">
    <div className="flex flex-auto flex-wrap items-center gap-2">{start}</div>
    {/* 空の end を置くと、start が行の幅を埋めたときに高さ 0 の行と行の間隔だけが下に残る */}
    {end && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{end}</div>}
  </div>
);

/**
 * ツールバーの部品のまとまり。外側の行はまとまりの境目で先に折り返し、
 * 1 行に収まらないまとまりだけが中で折り返す
 */
export const ToolbarGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-wrap items-center gap-2">{children}</div>
);

/**
 * ToolbarGroup を左から並べる。まとまりの間をまとまりの中（8px）より広い 24px にして、
 * 間隔の差でまとまりを示す
 */
export const ToolbarGroups: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">{children}</div>
);

/** ツールバーの並び順の選択欄。前にアイコンを置き、名前は aria-label で付ける */
export const ToolbarSortSelect: React.FC<CompactSelectProps> = (props) => (
  <div className="flex items-center gap-1">
    <ArrowDownUp className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
    <CompactSelect aria-label="並び順" {...props} />
  </div>
);

export const ToolbarDivider: React.FC = () => (
  <span aria-hidden="true" className="mx-1 h-8 w-px bg-border" />
);
