import type React from "react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/** 画像にする前の文字の数。0 になるまで PDF の描画（data-report-ready）を待たせる */
let pending = 0;
/** 画像にできなかった文字のうち、まだ表示している数。文字が変わるか紙面を閉じると減る */
let failed = 0;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** ReportRoot が読む。描画の途中の文字があるか、画像にできなかった文字があるか */
export function useReportTextImages(): { pending: boolean; failed: boolean } {
  const pendingNow = useSyncExternalStore(subscribe, () => pending > 0);
  const failedNow = useSyncExternalStore(subscribe, () => failed > 0);
  return { pending: pendingNow, failed: failedNow };
}

/** 紙面の解像度。11.5pt の文字が 300dpi 以上になる倍率 */
const SCALE = 4;

interface TextImage {
  src: string;
  width: number;
  height: number;
}

/**
 * 文字のまま表示している要素の書体・色・行の高さで文字を描く。
 * ベースラインは Chrome が行の中に置いた位置（整数に丸めた値）を、行末に置いた高さ 0 の要素で測る
 */
function drawText(element: HTMLElement, text: string): TextImage {
  const style = getComputedStyle(element);
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("canvas の 2d context を取得できません");
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  element.append(marker);
  const lineTop = element.getBoundingClientRect().top + element.clientTop;
  const baseline =
    marker.getBoundingClientRect().bottom - lineTop - Number.parseFloat(style.paddingTop);
  marker.remove();
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.font = font;
  const height = Number.parseFloat(style.lineHeight);
  const canvas = context.canvas;
  canvas.width = Math.ceil(context.measureText(text).width * SCALE);
  canvas.height = Math.ceil(height * SCALE);
  context.scale(SCALE, SCALE);
  context.font = font;
  context.fillStyle = style.color;
  context.fillText(text, 0, baseline);
  return { src: canvas.toDataURL("image/png"), width: canvas.width / SCALE, height };
}

/**
 * 各ページに繰り返すヘッダーの文字を画像にする。
 * Chrome の PDF で文字のままにすると、ページをまたいで本文をコピーしたときに Acrobat がヘッダーの文字も含める。
 * document.fonts の無い環境（jsdom）では文字のまま表示する
 */
export const ReportTextImage: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState<{ text: string } & TextImage>();
  const finishRef = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !document.fonts) return;
    let active = true;
    let didFail = false;
    pending++;
    // 描画済みの紙面で文字が変わったときも、data-report-ready を外させる
    notify();
    const finish = () => {
      if (!active) return;
      active = false;
      pending--;
      notify();
    };
    finishRef.current = finish;
    document.fonts.ready
      .then(async () => {
        if (!active) return;
        const drawn = drawText(element, text);
        const img = new Image();
        img.src = drawn.src;
        await img.decode();
        // 画像を描画してから待ちを解く（下の effect）
        if (active) setImage({ text, ...drawn });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error(`報告書のヘッダーの文字「${text}」を画像にできませんでした`, error);
        didFail = true;
        failed++;
        finish();
      });
    return () => {
      finish();
      if (didFail) {
        failed--;
        notify();
      }
    };
  }, [text]);
  useLayoutEffect(() => {
    if (image?.text === text) finishRef.current?.();
  }, [image, text]);
  return (
    <span ref={ref} className={className}>
      {image?.text === text ? (
        <img
          src={image.src}
          alt={text}
          className="inline-block align-top"
          style={{ width: image.width, height: image.height }}
        />
      ) : (
        text
      )}
    </span>
  );
};
