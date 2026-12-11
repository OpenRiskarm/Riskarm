import { REPORT_PAGINATION_EVENT, type ReportPageMap, type RiskLevel } from "@riskarm/shared";
import { Link } from "lucide-react";
import type React from "react";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  nextHeadingLevel,
  SectionHeadingLevelContext,
} from "../../../shared/components/section-heading";
import { errorBoxClass } from "../../../shared/components/styles";
import {
  type FindingRefResolver,
  type MarkdownRender,
  renderMarkdown,
  useMarkdownHighlighter,
} from "../../../shared/utils/markdown";
import reportFontLicense from "../fonts/LICENSE.txt?url";
import { highlightReportCode } from "../report-code-highlight";
import { stripReportControlAttributes } from "../report-markdown";
import { REPORT_CONTENT_WIDTH, REPORT_PAPER_WIDTH } from "./report-paper-size";
import { useReportTextImages } from "./report-text-image";
import "../styles/report-fonts.css";
import "../styles/report-design.css";

const ReportPageMapContext = createContext<ReportPageMap>({});

/** 報告書専用の配色・書体と、PDF描画の準備状態を管理する。 */
export const ReportRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [rendered, setRendered] = useState(false);
  const [pageMap, setPageMap] = useState<ReportPageMap>();
  const { loading, failed } = useMarkdownHighlighter();
  const textImages = useReportTextImages();
  useEffect(() => {
    setRendered(true);
    const receive = (event: Event) => setPageMap((event as CustomEvent<ReportPageMap>).detail);
    window.addEventListener(REPORT_PAGINATION_EVENT, receive);
    return () => window.removeEventListener(REPORT_PAGINATION_EVENT, receive);
  }, []);
  return (
    <ReportPageMapContext value={pageMap ?? {}}>
      <main
        className="report-preview-root min-h-screen bg-surface-strong pb-16 print:min-h-0 print:bg-report-paper print:pb-0 print:[&~*]:hidden"
        data-report-ready={
          rendered && !loading && !failed && !textImages.pending && !textImages.failed
            ? true
            : undefined
        }
        data-report-pagination={pageMap ? JSON.stringify(pageMap) : undefined}
      >
        <link rel="license" href={reportFontLicense} />
        {failed && (
          <p
            role="alert"
            data-report-error
            className={`${errorBoxClass} mx-auto mt-4 ${REPORT_PAPER_WIDTH} print:hidden`}
          >
            コードを色分けして表示できませんでした。ページを再読み込みしてください。
          </p>
        )}
        {textImages.failed && (
          <p
            role="alert"
            data-report-error
            className={`${errorBoxClass} mx-auto mt-4 ${REPORT_PAPER_WIDTH} print:hidden`}
          >
            ページのヘッダーを PDF 用の画像にできませんでした。ページを再読み込みしてください。
          </p>
        )}
        {children}
      </main>
    </ReportPageMapContext>
  );
};
export { REPORT_CONTENT_WIDTH, REPORT_PAPER_WIDTH };

/** 危険度は色帯と文字で示す。緊急以外の文字は中立色を使う。 */
export const RISK_FILL: Record<RiskLevel, string> = {
  緊急: "report-risk report-risk-critical",
  高: "report-risk report-risk-high",
  中: "report-risk report-risk-medium",
  低: "report-risk report-risk-low",
  その他: "report-risk report-risk-other",
};
export const ReportHeadingLevelContext = createContext<3 | 4>(3);

/** 紙面の節見出しは危険度によらず中立色で統一する。 */
export const ReportHeading: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = "",
}) => {
  const Heading = `h${useContext(ReportHeadingLevelContext)}` as const;
  return <Heading className={`report-section-heading ${className}`}>{children}</Heading>;
};

/** 長い本文はページ間で分割し、見出しは後続の本文と同じページに置く。 */
export const ReportSection: React.FC<{
  title: string;
  children: React.ReactNode;
  keepTogether?: boolean;
  className?: string;
  id?: string;
}> = ({ title, children, className = "", id }) => {
  const level = useContext(ReportHeadingLevelContext);
  return (
    <section id={id} className={`report-section ${className}`}>
      <ReportHeading>{title}</ReportHeading>
      <SectionHeadingLevelContext value={nextHeadingLevel(level)}>
        <div className={reportBodyClass}>{children}</div>
      </SectionHeadingLevelContext>
    </section>
  );
};
export const reportBodyClass = "report-body";

/**
 * 本文の Finding の参照の解決。ドメインの報告書だけで値を渡し、参照先の節へのページ内リンクにする。
 * 値を渡さない Finding 単体の報告書とフォームのプレビューでは、他の Finding を含まないので参照をラベルの文字にする
 */
export const ReportFindingRefContext = createContext<FindingRefResolver | undefined>(undefined);

/** サニタイズと構文色付けを通し、本文の表とコードを描画する。 */
export const ReportHtml: React.FC<{ markdown: string; render?: MarkdownRender }> = ({
  markdown,
  render = renderMarkdown,
}) => {
  const { version } = useMarkdownHighlighter();
  const level = useContext(SectionHeadingLevelContext);
  const resolveFindingRef = useContext(ReportFindingRefContext);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version changes after language loading.
  const html = useMemo(
    () => stripReportControlAttributes(render(markdown, level, resolveFindingRef)),
    [render, markdown, level, resolveFindingRef, version],
  );
  const ref = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: React replaces the code blocks whenever html changes.
  useLayoutEffect(() => {
    if (ref.current) highlightReportCode(ref.current);
  }, [html]);
  return (
    <div
      ref={ref}
      className="report-markdown"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML is sanitized before report control attributes are removed.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

/** ページ番号が決まっているか（サーバーPDFの2回目の描画だけ true） */
export const useReportHasPageNumbers = (): boolean =>
  Object.keys(useContext(ReportPageMapContext)).length > 0;

/**
 * サーバーPDFでは実ページ番号を表示する。番号が決まらない画面とブラウザの印刷では、
 * アイコンでリンクであることを示す。一覧の番号欄は列幅が固定で、評価パネルの番号欄は高さが固定の欄にあるので、
 * 番号を記入しても改ページは変わらない
 */
export const ReportPageLink: React.FC<{
  target: string;
  children?: React.ReactNode;
  numberOnly?: boolean;
}> = ({ target, children, numberOnly = false }) => {
  const page = useContext(ReportPageMapContext)[target];
  return (
    <a
      className="report-page-link"
      href={`#${target}`}
      data-report-page-target={target}
      data-report-page-pending={page ? undefined : true}
      aria-label={numberOnly ? `指摘事項へ移動${page ? `（${page}ページ）` : ""}` : undefined}
    >
      {children}
      <span className="report-page-number">
        {page ? (
          `${String(page).padStart(2, "0")}${numberOnly ? "" : "ページ"}`
        ) : (
          <>
            <Link className="report-page-link-icon" size="1em" aria-hidden />
            {numberOnly && "移動"}
          </>
        )}
      </span>
    </a>
  );
};

export const reportGridTableClass = "report-table report-grid-table";
