import type React from "react";
import { useCallback, useState } from "react";

/**
 * 画面の変化だけでは伝わらない操作の結果（キー操作での値の変更など）を読み上げる。
 * region を画面のどこかに置き、announce で文を渡す。
 *
 * @example
 * const { announce, region } = useLiveStatus();
 * announce("結果を「許可」にしました");
 * return <>{…}{region}</>;
 */
export function useLiveStatus(): { announce: (text: string) => void; region: React.ReactNode } {
  const [status, setStatus] = useState({ text: "", count: 0 });
  const announce = useCallback(
    (text: string) => setStatus((prev) => ({ text, count: prev.count + 1 })),
    [],
  );
  const region = (
    <p role="status" className="sr-only">
      {status.text}
      {/* 同じ文を続けて知らせるときも読み上げられるよう、回ごとに内容を変える */}
      {status.count % 2 === 1 ? "\u200b" : ""}
    </p>
  );
  return { announce, region };
}
