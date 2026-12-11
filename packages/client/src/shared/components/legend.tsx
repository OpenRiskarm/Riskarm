import type React from "react";
import { focusRingClass } from "./styles";
import { Tooltip } from "./tooltip";

export interface LegendEntry {
  key: string;
  /** アイコンや色の見本。読み上げでは名前だけを読む */
  mark: React.ReactNode;
  label: string;
  /** 名前だけでは意味が伝わらない項目の補足。hover と focus でツールチップに出す */
  description?: string;
  /** 名前の文字色。既定は text-text-primary */
  className?: string;
}

export interface LegendGroup {
  /** 「期待」「結果」のような、まとまりの見出し */
  caption?: string;
  entries: readonly LegendEntry[];
}

/** マトリクスの上に置く凡例。各項目はアイコンと短い名前だけにし、補足はツールチップに出す */
export const Legend: React.FC<{ groups: readonly LegendGroup[] }> = ({ groups }) => (
  <ul aria-label="凡例" className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
    {groups.map((group, index) => (
      <li
        // 見出しの無いまとまりもあるので位置をキーに使う。並びは定数で変わらない
        // biome-ignore lint/suspicious/noArrayIndexKey: 並びの変わらない定数の一覧
        key={index}
        className="flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        {group.caption && <span className="text-text-secondary">{group.caption}</span>}
        {group.entries.map((entry) => (
          <LegendItem key={entry.key} entry={entry} />
        ))}
      </li>
    ))}
  </ul>
);

const LegendItem: React.FC<{ entry: LegendEntry }> = ({ entry }) => {
  const body = (
    <span
      className={`inline-flex items-center gap-1.5 ${entry.className ?? "text-text-primary"} ${
        entry.description
          ? `cursor-help rounded-sm underline decoration-dotted underline-offset-2 ${focusRingClass}`
          : ""
      }`}
      // 補足のある項目はキーボードでもツールチップを開けるようにする
      tabIndex={entry.description ? 0 : undefined}
    >
      <span aria-hidden="true" className="inline-flex shrink-0">
        {entry.mark}
      </span>
      {entry.label}
      {/* 読み上げの閲覧モードでも補足を読めるようにする */}
      {entry.description && <span className="sr-only">（{entry.description}）</span>}
    </span>
  );
  return entry.description ? (
    <Tooltip content={entry.description} openOnPress>
      {body}
    </Tooltip>
  ) : (
    body
  );
};
