import type React from "react";
import { buttonBoxClasses, iconButtonBoxClasses } from "./button";
import { asideColumnClass, mainWithAsideClass } from "./styles";
import { TableCell, TableRow } from "./table";
import { type RouteTab, RouteTabs } from "./tabs";

/** 読み込み中の文字の代わりに置く灰色のカプセル。大きさは className で最終的な内容に合わせる */
export const Skeleton: React.FC<{ className?: string }> = ({ className = "h-4 w-full" }) => (
  <span aria-hidden="true" className={`block rounded-full skeleton-shimmer ${className}`} />
);

/** Button（アイコン付き）と同じ余白と文字を見えないまま置き、読み込み後のボタンと同じ幅にする */
export const ButtonSkeleton: React.FC<{ label: string; size?: "sm" | "md" }> = ({
  label,
  size = "md",
}) => {
  const { box, icon } = buttonBoxClasses(size);
  return (
    <span aria-hidden="true" className={`${box} rounded-full border-transparent skeleton-shimmer`}>
      <span className={icon} />
      <span className="invisible">{label}</span>
    </span>
  );
};

/** 枠の無い IconButton（RowActionsMenu の「…」など）と同じ大きさのスケルトン */
const IconButtonSkeleton: React.FC = () => {
  const { box, icon } = iconButtonBoxClasses("sm");
  return (
    <span aria-hidden="true" className={`${box} rounded-full skeleton-shimmer`}>
      <span className={icon} />
    </span>
  );
};

/** 長さの違う行を並べ、文字の並びに見せる */
const CELL_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/6", "w-2/5"];

interface SkeletonRowsProps {
  /** 列の数か、列ごとのセルの class（読み込み後の列と同じ幅や隠し方にする） */
  columns: number | readonly string[];
  rows?: number;
  label?: string;
}

/** 表の tbody に置く読み込み中の行。列数は見出しに合わせる */
export const SkeletonRows: React.FC<SkeletonRowsProps> = ({
  columns,
  rows = 5,
  label = "読み込み中",
}) => (
  <>
    {Array.from({ length: rows }, (_, row) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数の行
      <TableRow key={row} aria-hidden={row > 0 || undefined}>
        {(typeof columns === "number" ? Array.from({ length: columns }, () => "") : columns).map(
          (className, column) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数のセル
            <TableCell key={column} className={className}>
              {row === 0 && column === 0 && (
                <span role="status" aria-label={label} className="sr-only">
                  {label}
                </span>
              )}
              <Skeleton className={`h-4 ${CELL_WIDTHS[(row + column) % CELL_WIDTHS.length]}`} />
            </TableCell>
          ),
        )}
      </TableRow>
    ))}
  </>
);

interface SkeletonBlockProps {
  rows?: number;
  /** 1行の大きさ。最終的な行の高さに合わせる */
  rowClassName?: string;
  label?: string;
}

/** 表やマトリクスの代わりに置く読み込み中の行の並び（aria-busy と読み上げ付き） */
export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({
  rows = 4,
  rowClassName = "h-8 w-full",
  label = "読み込み中",
}) => (
  <div aria-busy="true" className="flex flex-col gap-2">
    <span role="status" className="sr-only">
      {label}
    </span>
    {Array.from({ length: rows }, (_, row) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数の行
      <Skeleton key={row} className={rowClassName} />
    ))}
  </div>
);

interface PageSkeletonProps {
  label?: string;
  /** PageHeader に breadcrumbs を渡さない画面では false にする */
  breadcrumbs?: boolean;
  /**
   * PageHeader に actions か menuItems を渡す画面。ボタン（h-9）の分だけ見出しの行が高くなる。
   * ボタンの文字を渡すと、読み込み後のボタン（ButtonLink の md、アイコン付き）と同じ幅のスケルトンを見出しの右に並べる
   */
  actions?: boolean | readonly string[];
  /** PageHeader に menuItems を渡す画面。actions の右に「…」のスケルトンを置く */
  menu?: boolean;
  /** PageHeader に tabs を渡す画面。タブが読み込む前から決まっていれば、PageHeader と同じものを渡して描く */
  tabs?: boolean | { label: string; items: readonly RouteTab[] };
  /** 見出しの下の補足（meta）の行。省略すると tabs と同じ（タブのある画面は meta も渡すものが多い） */
  meta?: boolean;
  /** 本文の右に情報欄（mainWithAsideClass）を置く画面 */
  aside?: boolean;
}

/**
 * 画面の読み込み中に置く、見出しと本文のスケルトン。
 * 読み込みが終わっても見出しや本文の位置が動かないよう、PageHeader と同じ余白と行の高さにする
 */
export const PageSkeleton: React.FC<PageSkeletonProps> = ({
  label = "読み込み中",
  breadcrumbs = true,
  actions = false,
  menu = false,
  tabs = false,
  meta = Boolean(tabs),
  aside = false,
}) => {
  const body = (
    <div className="flex min-w-0 flex-col gap-3">
      {CELL_WIDTHS.map((width) => (
        <Skeleton key={width} className={`h-4 ${width}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy="true">
      <span role="status" aria-label={label} className="sr-only">
        {label}
      </span>
      {/* 行の高さは PageHeader のパンくずリスト（text-sm）と見出し（text-xl）に合わせる */}
      <div className="mb-6 flex flex-col gap-1">
        {breadcrumbs && (
          <div className="flex h-5 items-center">
            <Skeleton className="h-4 w-56" />
          </div>
        )}
        {/* PageHeader は見出しを上端にそろえるので、ボタンのある画面は見出しの行を下へ伸ばす */}
        <div className="flex items-start justify-between gap-4">
          <div className={`flex min-w-0 flex-1 flex-col gap-1 ${actions ? "min-h-9" : ""}`}>
            <Skeleton className="h-7 w-96 max-w-full" />
            {meta && (
              <div className="flex h-5 items-center">
                <Skeleton className="h-4 w-80 max-w-full" />
              </div>
            )}
          </div>
          {(typeof actions === "object" || menu) && (
            <div className="flex shrink-0 items-center gap-2">
              {typeof actions === "object" &&
                actions.map((label) => <ButtonSkeleton key={label} label={label} />)}
              {menu && <IconButtonSkeleton />}
            </div>
          )}
        </div>
        {typeof tabs === "object" ? (
          <div className="mt-3">
            <RouteTabs tabs={tabs.items} label={tabs.label} />
          </div>
        ) : (
          // タブの行は RouteTabs（py-2 の text-sm と下線）と同じ高さ
          tabs && (
            <div className="mt-3 flex h-9 items-center gap-8 border-b border-border px-4">
              {CELL_WIDTHS.slice(0, 4).map((width) => (
                <Skeleton key={width} className="h-4 w-12" />
              ))}
            </div>
          )
        )}
      </div>
      {aside ? (
        <div className={mainWithAsideClass}>
          {body}
          <div className={`${asideColumnClass} gap-3`}>
            {CELL_WIDTHS.slice(0, 3).map((width) => (
              <Skeleton key={width} className={`h-4 ${width}`} />
            ))}
          </div>
        </div>
      ) : (
        body
      )}
    </div>
  );
};
