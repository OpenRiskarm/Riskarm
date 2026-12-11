import {
  calculateRiskLevel,
  feasibilityValues,
  formatJapaneseDate,
  type ReportHeader,
  RISK_CRITERIA,
  riskLevelValues,
  severityValues,
} from "@riskarm/shared";
import type React from "react";
import { findingDisplayTitle } from "../../../shared/components/finding-content/display-title";
import type { ReportDomain, ReportFinding } from "../types";
import { ReportAssessment } from "./report-assessment";
import { ReportPaper } from "./report-paper";
import { ReportPageLink, RISK_FILL, useReportHasPageNumbers } from "./report-ui";

/** 概要、6件ごとの一覧、評価基準、診断実施項目を独立した紙面に配置する。 */
export const ReportSummary: React.FC<{
  header: ReportHeader;
  /** 表紙付きのレイアウトでは表紙にタイトルがあるので渡さない */
  title?: string;
  domain: ReportDomain;
  findings: readonly ReportFinding[];
  notFoundFindings: readonly ReportFinding[];
  notFoundPrefix: string;
  linkFindings?: boolean;
  continuation?: React.ReactNode;
}> = ({
  header,
  title,
  domain,
  findings,
  notFoundFindings,
  notFoundPrefix,
  linkFindings = true,
  continuation,
}) => {
  const counts = riskLevelValues.map((level) => ({
    level,
    count: findings.filter((f) => f.riskLevel === level).length,
  }));
  const highest = counts.find((item) => item.count > 0)?.level;
  const hasResults = findings.length + notFoundFindings.length > 0;
  const hasPageNumbers = useReportHasPageNumbers();
  return (
    <>
      <ReportPaper header={header} context="診断結果の概要">
        <section id="report-summary">
          <h2 className="report-chapter-heading">診断結果の概要</h2>
          {highest ? (
            <ReportAssessment
              risk={highest}
              label="最も高い危険度"
              metrics={[{ label: "検出件数", value: `${findings.length}件` }]}
              footer={counts
                .filter((item) => item.count)
                .map((item) => `${item.level} ${item.count}`)
                .join(" / ")}
            />
          ) : (
            <p className="mb-6">検出された脆弱性はありません。</p>
          )}
          <h3 className="report-section-heading">診断対象と期間</h3>
          <table className="report-table report-target-table">
            <tbody>
              <tr>
                <th scope="row">診断対象</th>
                <td>{domain.name}</td>
              </tr>
              <tr>
                <th scope="row">対象URL</th>
                <td>{domain.url || "—"}</td>
              </tr>
              {(domain.startDate || domain.endDate) && (
                <tr>
                  <th scope="row">診断期間</th>
                  <td>
                    {formatJapaneseDate(domain.startDate)} 〜 {formatJapaneseDate(domain.endDate)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {title && <p className="report-summary-title">{title}</p>}
          {!hasResults && !domain.surveyItems?.length && continuation}
        </section>
      </ReportPaper>
      {[
        { items: findings, title: "検出された脆弱性一覧", detected: true },
        { items: notFoundFindings, title: "検出されなかった脆弱性一覧", detected: false },
      ].flatMap((group) =>
        Array.from({ length: Math.ceil(group.items.length / 6) }, (_, page) => (
          <ReportPaper
            key={`${group.detected}-${group.items[page * 6]?.id}`}
            header={header}
            context={group.title}
          >
            <section>
              <h2 className="report-chapter-heading">{group.title}</h2>
              <table className="report-table report-index-table" aria-label={group.title}>
                <thead>
                  <tr>
                    <th className="report-index-number" scope="col">
                      番号
                    </th>
                    <th scope="col">{group.detected ? "脆弱性名・評価" : "脆弱性名"}</th>
                    {group.detected && (
                      <th scope="col" className="report-index-risk">
                        危険度
                      </th>
                    )}
                    {linkFindings && (
                      <th className="report-index-page" scope="col">
                        {hasPageNumbers ? "ページ" : "リンク"}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {group.items.slice(page * 6, page * 6 + 6).map((finding, i) => (
                    <tr key={finding.id}>
                      <td className="report-index-number">
                        {String(page * 6 + i + 1).padStart(2, "0")}
                      </td>
                      <td className="report-index-title">
                        {linkFindings ? (
                          <a href={`#finding-${finding.id}`}>
                            {findingDisplayTitle(finding, notFoundPrefix)}
                          </a>
                        ) : (
                          findingDisplayTitle(finding, notFoundPrefix)
                        )}
                        {group.detected && (
                          <span className="report-index-metrics">
                            被害度 {finding.severity} / 実現度{" "}
                            {finding.feasibility === "不可" ? "無" : finding.feasibility}
                          </span>
                        )}
                      </td>
                      {group.detected && (
                        <td className="report-index-risk">
                          <span className={RISK_FILL[finding.riskLevel]}>{finding.riskLevel}</span>
                        </td>
                      )}
                      {linkFindings && (
                        <td className="report-index-page">
                          <ReportPageLink target={`finding-${finding.id}`} numberOnly />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </ReportPaper>
        )),
      )}
      {hasResults && (
        <ReportPaper header={header} context="評価基準">
          <section id="report-criteria">
            <h2 className="report-chapter-heading">評価基準</h2>
            <table className="report-table report-criteria-table">
              <thead>
                <tr>
                  <th scope="col">危険度</th>
                  <th scope="col">概要</th>
                </tr>
              </thead>
              <tbody>
                {RISK_CRITERIA.map((item) => (
                  <tr key={item.level}>
                    <td>
                      <span className={RISK_FILL[item.level]}>{item.level}</span>
                    </td>
                    <td>{item.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="report-section-heading mt-6">危険度の判定基準</h3>
            <RiskMatrix />
            {!domain.surveyItems?.length && continuation}
          </section>
        </ReportPaper>
      )}
      {!!domain.surveyItems?.length && (
        <ReportPaper header={header} context="診断実施項目">
          <SurveyItems items={domain.surveyItems} />
          {continuation}
        </ReportPaper>
      )}
    </>
  );
};
const SurveyItems: React.FC<{ items: readonly string[] }> = ({ items }) => (
  <section>
    <h2 className="report-chapter-heading">診断実施項目</h2>
    <ol className="report-body list-decimal pl-6">
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Survey items keep their saved order and may repeat.
        <li key={`${i}-${item}`}>{item}</li>
      ))}
    </ol>
  </section>
);

const RiskMatrix: React.FC = () => (
  <table className="report-table report-matrix" aria-label="危険度の判定基準">
    <colgroup>
      <col className="report-matrix-axis-column" />
      <col className="report-matrix-value-column" />
      {severityValues.map((s) => (
        <col key={s} />
      ))}
    </colgroup>
    <thead>
      <tr>
        <td rowSpan={2} colSpan={2} aria-hidden="true" />
        <th colSpan={5} scope="colgroup">
          被害度
        </th>
      </tr>
      <tr>
        {severityValues.map((s) => (
          <th key={s} scope="col">
            {s}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {feasibilityValues.map((f, index) => (
        <tr key={f}>
          {index === 0 && (
            <th rowSpan={feasibilityValues.length} scope="rowgroup">
              実現度
            </th>
          )}
          <th scope="row">{f === "不可" ? "無" : f}</th>
          {severityValues.map((s) => {
            const risk = calculateRiskLevel(s, f);
            return (
              <td key={s}>
                <span className={RISK_FILL[risk]}>
                  <span>{risk}</span>
                </span>
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  </table>
);
