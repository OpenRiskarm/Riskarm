import { formatJapaneseDate, type ReportTitlePart } from "@riskarm/shared";
import type React from "react";
import type { ReportDomain } from "../types";

/** 表紙も本文と同じ文字・余白・アクセントの規則で組む。 */
export const ReportCover: React.FC<{
  titleParts: readonly ReportTitlePart[];
  author: string;
  date?: string;
  domain?: ReportDomain;
}> = ({ titleParts, author, date, domain }) => (
  <section aria-label="表紙" data-theme="light" className="report-sheet report-cover">
    <div className="report-cover-header">
      <span className="report-wordmark">Riskarm</span>
      <span className="report-cover-kicker">REPORT{date ? ` / ${date.slice(0, 4)}` : ""}</span>
    </div>
    <div className="report-cover-main">
      <p className="report-cover-kicker">VULNERABILITY ASSESSMENT</p>
      <h2 className="report-cover-title">
        {titleParts.map((part, index) =>
          part.variable ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: 部分の並びはテンプレートで決まり、入れ替わらない
            <span key={index} className="report-cover-title-value">
              {part.text}
            </span>
          ) : (
            part.text
          ),
        )}
      </h2>
      <div className="report-cover-accent" />
      {domain && <p className="report-cover-target">{domain.name}</p>}
    </div>
    <dl className="report-cover-meta">
      {domain && (domain.startDate || domain.endDate) && (
        <div>
          <dt>診断期間</dt>
          <dd>
            {formatJapaneseDate(domain.startDate)} 〜 {formatJapaneseDate(domain.endDate)}
          </dd>
        </div>
      )}
      {date && (
        <div>
          <dt>作成日</dt>
          <dd>{formatJapaneseDate(date)}</dd>
        </div>
      )}
    </dl>
    {author && (
      <dl className="report-cover-author">
        <dt>作成者</dt>
        <dd>{author}</dd>
      </dl>
    )}
  </section>
);
