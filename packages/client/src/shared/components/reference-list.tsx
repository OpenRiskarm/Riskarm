import type { Reference } from "@riskarm/shared";
import type React from "react";
import { linkClass } from "./styles";

interface ReferenceListProps {
  references: readonly Reference[];
  className?: string;
  itemClassName?: string;
  /** 報告書用。紙でも参照先が読めるよう URL を文字でも出し、装飾は紙面の CSS に任せる */
  print?: boolean;
}

/** 参考文献の番号付き一覧。「タイトル（発行元）」を URL へのリンクとして表示する */
export const ReferenceList: React.FC<ReferenceListProps> = ({
  references,
  className,
  itemClassName = "break-all",
  print = false,
}) => (
  <ol className={className}>
    {references.map((reference, index) => {
      const label = reference.publisher
        ? `${reference.title}（${reference.publisher}）`
        : reference.title;
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ参考文献を重ねて登録できるので、並び順のほかに一意な値が無い
        <li key={index} className={itemClassName}>
          {reference.url ? (
            <>
              <a
                href={reference.url}
                target="_blank"
                rel="noreferrer noopener"
                className={print ? undefined : linkClass}
              >
                {label}
                {!print && <span className="sr-only">（新しいタブで開く）</span>}
              </a>
              {/* 旧形式から変換した参考文献は URL がタイトルなので、同じ文字を2回出さない */}
              {print && !reference.url.startsWith(reference.title) && (
                <span className="block wrap-anywhere">{reference.url}</span>
              )}
            </>
          ) : (
            label
          )}
        </li>
      );
    })}
  </ol>
);
