import type React from "react";
import { animateChildren } from "../utils/animate-children";

/** 親の gap の値ごとに、置き場で打ち消す margin と、中身と隣の要素の間を空ける margin */
const SLOT_CLASS = {
  3: { top: ["-mt-3", "mt-3"], bottom: ["-mb-3", "mb-3"] },
  4: { top: ["-mt-4", "mt-4"], bottom: ["-mb-4", "mb-4"] },
  8: { top: ["-mt-8", "mt-8"], bottom: ["-mb-8", "mb-8"] },
} as const;

interface AnimatedSlotProps {
  /** 置いた flex の列の gap（Tailwind の gap-3 などの値） */
  parentGap: keyof typeof SLOT_CLASS;
  /** 中身が付く隣の要素の側。上の要素に続けるなら top、下の要素の手前に置くなら bottom */
  side: "top" | "bottom";
  /** 出し入れする中身。出さないときは false や null を渡す */
  children: React.ReactNode;
}

/**
 * 流れの中に出入りする知らせなどの置き場。出入りで高さを伸び縮みさせ、隣の欄が動く理由を見せる。
 * 置き場は空でも親の gap を 1 つ取るので、負の margin で打ち消し、中身を出すときだけ同じ長さを空ける。
 * 中身の margin は置き場の高さに入るので、出入りで高さとともに伸び縮みする
 */
export const AnimatedSlot: React.FC<AnimatedSlotProps> = ({ parentGap, side, children }) => {
  const [slotClass, contentClass] = SLOT_CLASS[parentGap][side];
  return (
    <div ref={animateChildren} className={`flex flex-col ${slotClass}`}>
      {children ? <div className={contentClass}>{children}</div> : null}
    </div>
  );
};
