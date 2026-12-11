import { FileDown, type LucideIcon, Printer, Settings } from "lucide-react";
import type React from "react";
import { ActionIcons } from "../../../shared/components/action-icons";
import { Button, ButtonLink } from "../../../shared/components/button";
import { IS_DEMO } from "../../demo/is-demo";
import { type ReportFileSource, useReportFileDownload } from "../use-reports";
import {
  REPORT_TOOLBAR_CLASS,
  REPORT_TOOLBAR_END_CLASS,
  REPORT_TOOLBAR_ROW_CLASS,
  REPORT_TOOLBAR_START_CLASS,
} from "./report-status";

/** PDF のほかに出力する形式（Markdown、CSV など）。label はボタンの文字 */
export interface ReportFileButton {
  label: string;
  icon: LucideIcon;
  source: ReportFileSource;
}

interface ReportToolbarProps {
  /** 画面の h1。紙面の見出しは並べ替えられるので、画面の題名はここだけに置く */
  title: string;
  pdf: ReportFileSource;
  /** PDF の左に並べる、ほかの形式の出力 */
  files?: readonly ReportFileButton[];
  /** 戻り先の画面。label はボタンの文字で、行き先の名前を書く */
  back: { to: string; label: string };
  /** 報告書の設定の画面。設定を持つ報告書だけに渡す */
  settingsTo?: string;
  /** 出力の操作の左に置く、紙面の表示を変える操作 */
  controls?: React.ReactNode;
}

export const ReportToolbar: React.FC<ReportToolbarProps> = ({
  title,
  pdf,
  files = [],
  back,
  settingsTo,
  controls,
}) => {
  const pdfDownload = useReportFileDownload(pdf, "PDFの生成に失敗しました");
  return (
    <header className={`sticky top-0 z-50 ${REPORT_TOOLBAR_CLASS}`}>
      <div className={REPORT_TOOLBAR_ROW_CLASS}>
        <div className={REPORT_TOOLBAR_START_CLASS}>
          <ButtonLink to={back.to} variant="secondary" size="sm" icon={ActionIcons.back} outline>
            {back.label}
          </ButtonLink>
          <h1 className="text-sm font-medium text-text-primary truncate" title={title}>
            {title}
          </h1>
        </div>

        <div className={REPORT_TOOLBAR_END_CLASS}>
          {controls}
          {settingsTo && (
            <ButtonLink to={settingsTo} variant="secondary" size="sm" icon={Settings}>
              設定
            </ButtonLink>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={Printer}
            onClick={() => window.print()}
            tooltip="印刷の画面で「背景のグラフィック」にチェックを入れ、「ヘッダーとフッター」のチェックを外してください"
          >
            印刷
          </Button>
          {files.map((file) => (
            <FileDownloadButton key={file.label} {...file} />
          ))}
          {/* デモではサーバーで PDF を生成できない。印刷の画面から PDF に保存できる */}
          {!IS_DEMO && (
            <Button
              variant="primary"
              size="sm"
              icon={FileDown}
              onClick={() => pdfDownload.mutate()}
              pending={pdfDownload.isPending}
              title="サーバーでPDFを生成してダウンロード"
            >
              PDFダウンロード
            </Button>
          )}
        </div>
      </div>
    </header>
  );
};

const FileDownloadButton: React.FC<ReportFileButton> = ({ label, icon, source }) => {
  const download = useReportFileDownload(source, `${label}の出力に失敗しました`);
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={icon}
      onClick={() => download.mutate()}
      pending={download.isPending}
    >
      {label}
    </Button>
  );
};
