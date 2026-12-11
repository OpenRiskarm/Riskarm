import type React from "react";

/**
 * 表のセルに 1 行で並べる値の一覧（発生箇所や対象のエンドポイント）。先頭の 1 件だけを書いて幅に収まらなければ省略し、
 * 残りは「+件数」で示す。全件は title と読み上げで示す。行の高さを値の数で変えないために使う
 *
 * @example
 * <OneLineList items={locations.map(({ method, path }) => `${method} ${path}`)} className="font-mono text-xs" />
 */
export const OneLineList: React.FC<{ items: readonly string[]; className?: string }> = ({
  items,
  className = "",
}) => {
  const [first, ...rest] = items;
  if (first === undefined) return null;
  return (
    <span title={items.join("\n")} className="flex items-center gap-1">
      <span className={`min-w-0 truncate ${className}`}>{first}</span>
      {rest.length > 0 && (
        <>
          <span aria-hidden="true" className="shrink-0 text-xs text-text-secondary">
            +{rest.length}
          </span>
          <span className="sr-only">、{rest.join("、")}</span>
        </>
      )}
    </span>
  );
};
