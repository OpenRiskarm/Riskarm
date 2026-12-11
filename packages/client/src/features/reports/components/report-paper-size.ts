/** A4の画面表示寸法。印刷時は@pageの余白を除いた本文幅を使う。 */
export const REPORT_PAPER_WIDTH = "w-[210mm]";
export const REPORT_CONTENT_WIDTH = "w-full";
export const REPORT_LANDSCAPE_WIDTH = "w-[297mm]";
export const REPORT_LANDSCAPE_SCROLLER_CLASS =
  "flex justify-center-safe overflow-x-auto px-10 pt-4 pb-8 print:block print:overflow-visible print:p-0";
/** 横向き紙面の中央を表示する。 */
export const scrollToHorizontalCenter = (element: HTMLDivElement | null) => {
  if (element) element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
};
