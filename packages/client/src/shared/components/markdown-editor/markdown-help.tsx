import { CircleQuestionMark } from "lucide-react";
import type React from "react";
import { useId } from "react";
import { insetFocusRingClass, popoverPanelClass } from "../styles";
import { hidePopoverUntilPlaced, placePopoverBelowTrigger } from "./popover-position";

const SYNTAX: [string, string][] = [
  ["**太字**", "太字"],
  ["*斜体*", "斜体"],
  ["`code`", "インラインコード"],
  ["```http … ```", "コードブロック（言語名でハイライト）"],
  ["- 項目 / 1. 項目", "リスト（Enter で継続）"],
  ["> 引用", "引用"],
  ["[文字](URL)", "リンク"],
  ["![説明](URL)", "画像（貼り付け・ドロップでも追加）"],
];

/** 記法の早見表。Popover API で開閉する */
export const MarkdownHelp: React.FC = () => {
  const id = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label="Markdown 記法のヘルプ"
        title="Markdown 記法のヘルプ"
        // 表示の切替と 4px の間隔で並ぶので、フォーカスの枠を内側に描く
        className={`p-1.5 rounded-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer ${insetFocusRingClass}`}
      >
        <CircleQuestionMark className="w-4 h-4" aria-hidden="true" />
      </button>
      <div
        id={id}
        popover="auto"
        onBeforeToggle={hidePopoverUntilPlaced}
        onToggle={placePopoverBelowTrigger}
        className={`${popoverPanelClass} w-80 p-4 text-xs text-text-secondary backdrop:bg-transparent`}
      >
        <p className="mb-2 font-semibold text-text-primary">Markdown 記法</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {SYNTAX.map(([syntax, meaning]) => (
            <div key={syntax} className="contents">
              <dt className="font-mono text-text-primary">{syntax}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-text-secondary">
          Tab はインデントになります。エディタから抜けるときは Esc を押してから Tab
          を押してください。
        </p>
      </div>
    </>
  );
};
