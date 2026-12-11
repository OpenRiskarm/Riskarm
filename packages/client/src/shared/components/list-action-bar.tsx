import type React from "react";
import { useEffect, useRef } from "react";

const HEIGHT_VAR = "--list-action-bar-height";

/**
 * 表やマトリクスのすぐ下の行。左に件数（summary）とキー操作のヒント（hint。キー操作のできるマトリクスだけ）、中央にページ送り、右に作成・追加・インポートのボタンを置く。
 * ボタンの並びは [副ボタン][主ボタン] で、主ボタンを右端に置く。ページ送りは左右が収まる間は行の中央に置く。
 * 表と同じ列の最後の子に置くと、列が画面より長い間は行ごと画面の下端に留まり、短ければ表のすぐ下に出る。
 * 浮いている間は行の背景で後ろの行を隠す。
 *
 * @example
 * <ListActionBar summary={<PageSummary … />} hint={<ShortcutHint … />} pagination={<PageNav … />}>
 *   <ButtonLink to="/domains/bulk-add" size="sm">ドメインをインポート</ButtonLink>
 *   <ButtonLink to="/domains/add" variant="primary" size="sm">ドメインを追加</ButtonLink>
 * </ListActionBar>
 */
export const ListActionBar: React.FC<{
  summary?: React.ReactNode;
  hint?: React.ReactNode;
  pagination?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ summary, hint, pagination, children }) => {
  const barRef = useRef<HTMLDivElement>(null);

  // 折り返して高くなっても、フォーカスした要素が浮いている行の後ろに隠れないよう、
  // 行の高さを html の scroll-padding-bottom（index.css）に渡す
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty(HEIGHT_VAR, `${bar.offsetHeight}px`);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, []);

  // ページ送りがあるときは行の幅を基準にする（@container/list-bar）。@3xl 以上では左右を同じ比率で広げて
  // ページ送りを中央に置き、左右が自分の内容より狭くならないようにする（min-w-max）ので、
  // 片方が広いと中央から外れても 1 行を保ち、3 つの内容が収まらないときだけ折り返す。
  // 背景はモーダル（surface-raised）の中ではその面に合わせる
  const side = pagination
    ? "@3xl/list-bar:min-w-max @3xl/list-bar:flex-1 @3xl/list-bar:basis-0"
    : "";
  return (
    <div
      ref={barRef}
      className={`sticky bottom-0 z-20 bg-surface py-2 in-[dialog]:bg-surface-raised ${pagination ? "@container/list-bar" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 @3xl/list-bar:justify-center">
        {(summary || hint || pagination) && (
          <div className={`flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 ${side}`}>
            {summary}
            {hint}
          </div>
        )}
        {pagination}
        {/* ボタンが無いときの右の領域は中央に置くためだけのものなので、@3xl 未満の幅では置かない */}
        {(children || pagination) && (
          <div
            className={`ml-auto flex-wrap items-center justify-end gap-2 ${side} ${children ? "flex" : "hidden @3xl/list-bar:flex"}`}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
};
