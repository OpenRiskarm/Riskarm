import {
  parseVulnerabilityListColumns,
  VULNERABILITY_LIST_COLUMNS_LABELS,
  vulnerabilityListColumnsValues,
} from "@riskarm/shared";
import type React from "react";
import { useSearchParams } from "react-router";
import { ErrorState } from "../../../shared/components/error-state";
import { ButtonSkeleton, Skeleton } from "../../../shared/components/skeleton";
import { segmentedControlBoxClasses } from "../../../shared/components/styles";
import { IS_DEMO } from "../../demo/is-demo";
import {
  REPORT_LANDSCAPE_SCROLLER_CLASS,
  REPORT_LANDSCAPE_WIDTH,
  REPORT_PAPER_WIDTH,
  scrollToHorizontalCenter,
} from "./report-paper-size";

/** ReportToolbar とスケルトンで共有する、ツールバーの帯と中の並び */
export const REPORT_TOOLBAR_CLASS =
  "bg-surface/95 print:hidden backdrop-blur-xs text-text-primary border-b border-border px-6 py-3";
export const REPORT_TOOLBAR_ROW_CLASS = "max-w-7xl mx-auto flex items-center justify-between gap-4";
export const REPORT_TOOLBAR_START_CLASS = "flex flex-1 items-center gap-4 min-w-0";
export const REPORT_TOOLBAR_END_CLASS = "flex shrink-0 items-center gap-3";

/** labels を持つものは 1 つの枠に隙間なく並ぶ選択肢（SegmentedControl）。selected は URL から選択中の位置を返す */
type ToolbarItem =
  | string
  | { labels: readonly string[]; selected: (search: URLSearchParams) => number };

/** デモではサーバーで PDF を生成できないので、ReportToolbar はこのボタンを表示しない */
const PDF_DOWNLOAD = IS_DEMO ? [] : ["PDFダウンロード"];

/**
 * 報告書の画面ごとの読み込み中の表示。back と items は、読み込み後の ReportToolbar の戻るボタンと右の操作の文字を左からの順に持つ。
 * スケルトンを読み込み後と同じ幅にするために使う
 */
const REPORT_SCREENS = {
  domain: {
    message: "報告書を生成中...",
    landscape: false,
    back: "ドメインの詳細に戻る",
    items: ["設定", "印刷", "Markdown（zip）", ...PDF_DOWNLOAD],
  },
  finding: {
    message: "Findingの報告書を生成中...",
    landscape: false,
    back: "Findingの詳細に戻る",
    items: ["印刷", "Markdown（zip）", ...PDF_DOWNLOAD],
  },
  vulnerabilities: {
    message: "脆弱性リストを生成中...",
    landscape: true,
    back: "ドメインの詳細に戻る",
    items: [
      {
        labels: vulnerabilityListColumnsValues.map(
          (value) => VULNERABILITY_LIST_COLUMNS_LABELS[value],
        ),
        selected: (search) =>
          vulnerabilityListColumnsValues.indexOf(
            parseVulnerabilityListColumns(search.get("columns")),
          ),
      },
      "印刷",
      "Markdown",
      "CSV",
      ...PDF_DOWNLOAD,
    ],
  },
} satisfies Record<
  string,
  { message: string; landscape: boolean; back: string; items: readonly ToolbarItem[] }
>;

export type ReportScreen = keyof typeof REPORT_SCREENS;

/** 報告書の読み込み中の表示。ReportToolbar と紙面の形のスケルトンを置き、読み込みが終わっても配置が動かないようにする */
export const ReportLoading: React.FC<{ screen: ReportScreen }> = ({ screen }) => {
  const { message, landscape, back, items } = REPORT_SCREENS[screen];
  const [searchParams] = useSearchParams();
  return (
    <main aria-busy="true" className="min-h-screen bg-surface-strong pb-16">
      <span role="status" className="sr-only">
        {message}
      </span>
      <header className={REPORT_TOOLBAR_CLASS}>
        <div aria-hidden="true" className={REPORT_TOOLBAR_ROW_CLASS}>
          <div className={REPORT_TOOLBAR_START_CLASS}>
            <ButtonSkeleton size="sm" label={back} />
            <Skeleton className="h-4 w-64" />
          </div>
          <div className={REPORT_TOOLBAR_END_CLASS}>
            {items.map((item) =>
              typeof item === "string" ? (
                <ButtonSkeleton key={item} size="sm" label={item} />
              ) : (
                <SegmentsSkeleton
                  key={item.labels.join()}
                  labels={item.labels}
                  selected={item.selected(searchParams)}
                />
              ),
            )}
          </div>
        </div>
      </header>
      {landscape ? <LandscapePaperSkeleton /> : <PortraitPaperSkeleton />}
    </main>
  );
};

const toolbarSegments = segmentedControlBoxClasses("md");

/** SegmentedControl と同じ余白と区切りで選択肢の文字を見えないまま置く。data-state は選択中の項目の目印 */
const SegmentsSkeleton: React.FC<{ labels: readonly string[]; selected: number }> = ({
  labels,
  selected,
}) => (
  <span className={`${toolbarSegments.root} rounded-full border-transparent skeleton-shimmer`}>
    {labels.map((label, index) => (
      <span
        key={label}
        data-state={index === selected ? "on" : "off"}
        className={`${toolbarSegments.item} invisible ${index === selected ? toolbarSegments.checkedItem : ""}`}
      >
        {label}
      </span>
    ))}
  </span>
);

const BODY_LINE_WIDTHS = ["w-full", "w-11/12", "w-full", "w-3/4", "w-5/6", "w-2/3"];

/** 帯は紙面の幅いっぱいの矩形なので、角を丸めず（rounded-full を付けず）skeleton-shimmer だけを付ける。高さは紙面の上端から 67pt の区切り線まで */
const BandSkeleton = () => (
  <div
    aria-hidden="true"
    className="mx-[19mm] h-[67pt] border-b border-report-border skeleton-shimmer"
  />
);

/** 縦の紙面。寸法は ReportPaper、中身は概要（中央の題名と本文）に合わせる */
const PortraitPaperSkeleton = () => (
  <div
    data-theme="light"
    className={`${REPORT_PAPER_WIDTH} mx-auto my-8 min-h-[297mm] bg-report-paper shadow-2xl`}
  >
    <BandSkeleton />
    <div className="mx-[19mm] flex flex-col gap-6 pt-[23pt]">
      <Skeleton className="h-[38pt] w-2/3" />
      <div className="flex flex-col gap-3">
        {BODY_LINE_WIDTHS.map((width, line) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数の行
          <Skeleton key={line} className={`h-6 ${width}`} />
        ))}
      </div>
    </div>
  </div>
);

const TABLE_ROW_COUNT = 6;

/**
 * 横の紙面。寸法と横スクロールの容器は ReportPaper、中身は脆弱性リスト（左寄せの題名と表）に合わせる。
 * 脆弱性リストは画面より長いことが多いので、読み込み中も縦のスクロールバーが出る高さにして、出たときに中央の紙面が横に動かないようにする
 */
const LandscapePaperSkeleton = () => (
  <div ref={scrollToHorizontalCenter} className={REPORT_LANDSCAPE_SCROLLER_CLASS}>
    <div
      data-theme="light"
      className={`${REPORT_LANDSCAPE_WIDTH} min-h-screen shrink-0 bg-report-paper shadow-2xl`}
    >
      <BandSkeleton />
      <div className="px-[19mm] pt-[23pt] pb-12">
        <Skeleton className="mb-6 h-[60px] w-1/3" />
        <div className="flex flex-col gap-2">
          {Array.from({ length: TABLE_ROW_COUNT }, (_, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 中身の無い固定数の行
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  </div>
);

/**
 * 報告書の取得の失敗。報告書の画面はサイドバーを持たないので、戻り先と再試行を置く。
 * data-report-error は、サーバーで PDF を描画するときに、待たずに失敗とするための目印。
 * サーバーはこの中の data-error-message の文をエラーの文にする
 */
export const ReportError: React.FC<
  Pick<
    React.ComponentProps<typeof ErrorState>,
    "error" | "notFoundMessage" | "back" | "notFoundBack" | "onRetry" | "retrying"
  >
> = (props) => (
  <main data-report-error>
    <ErrorState title="報告書の取得に失敗しました" fullPage {...props} />
  </main>
);
