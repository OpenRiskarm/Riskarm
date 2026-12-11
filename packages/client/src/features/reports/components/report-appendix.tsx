import {
  AUTHZ_ACTUAL_LABELS,
  AUTHZ_EXPECTATION_LABELS,
  AUTHZ_EXPECTATION_UNSET_LABEL,
  AuthzActual,
  authzCellKey,
  authzRowKey,
  authzRowLabel,
  authzRows,
  endpointLabel,
  isAuthzMismatch,
  type ReportAppendix as ReportAppendixData,
  type ReportHeader,
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
  testProgressValues,
} from "@riskarm/shared";
import type React from "react";
import { StepList } from "../../../shared/components/step-list";
import { renderStepMarkdown } from "../../../shared/utils/markdown";
import { ReportPaper } from "./report-paper";
import { ReportHtml, ReportSection, reportGridTableClass } from "./report-ui";

const headingClass = "report-chapter-heading";
const methodClass = "report-method-column";
const countClass = "report-count";
const RESULT_TEXT: Partial<Record<string, string>> = {
  SUSPICIOUS: "report-result-suspicious",
  VULNERABLE: "report-result-vulnerable",
};
const authzTableClass = "report-authz-table";
const mismatchClass = "report-authz-mismatch";

const hasAuthzMatrix = ({ authz }: ReportAppendixData): boolean =>
  authz.roles.length > 0 && authz.cells.length > 0;

/** 付録に出す節があるか */
export const hasAppendixContent = (appendix: ReportAppendixData): boolean =>
  appendix.scope.length > 0 ||
  appendix.testResults.length > 0 ||
  hasAuthzMatrix(appendix) ||
  appendix.flows.length > 0;

/** 報告書の付録。A4 横の紙面に、データのある節だけを出す */
export const ReportAppendix: React.FC<{ appendix: ReportAppendixData; header: ReportHeader }> = ({
  appendix,
  header,
}) => {
  const { scope, testResults, authz, flows } = appendix;
  const hasAuthz = hasAuthzMatrix(appendix);
  if (!hasAppendixContent(appendix)) return null;

  return (
    <>
      {scope.length > 0 && (
        <ReportPaper header={header} landscape context="付録 / 診断範囲">
          <div className="report-appendix">
            <ScopeSection scope={scope} />
          </div>
        </ReportPaper>
      )}
      {testResults.length > 0 && (
        <ReportPaper header={header} landscape context="付録 / 実施結果">
          <div className="report-appendix">
            <TestResultsSection scope={scope} testResults={testResults} />
          </div>
        </ReportPaper>
      )}
      {hasAuthz && (
        <ReportPaper header={header} landscape context="付録 / 認可マトリクス">
          <div className="report-appendix">
            <AuthzSection authz={authz} />
          </div>
        </ReportPaper>
      )}
      {flows.length > 0 && (
        <ReportPaper header={header} landscape context="付録 / 遷移フロー">
          <div className="report-appendix">
            <FlowsSection flows={flows} />
          </div>
        </ReportPaper>
      )}
    </>
  );
};

const ScopeSection: React.FC<{ scope: ReportAppendixData["scope"] }> = ({ scope }) => {
  const groups: { origin: string; endpoints: ReportAppendixData["scope"] }[] = [];
  for (const endpoint of scope) {
    const last = groups.at(-1);
    if (last?.origin === endpoint.origin) last.endpoints.push(endpoint);
    else groups.push({ origin: endpoint.origin, endpoints: [endpoint] });
  }
  return (
    <section className="report-section">
      <h2 className={headingClass}>付録 / 診断範囲</h2>
      {groups.map(({ origin, endpoints }) => (
        <table
          key={endpoints[0]?.id}
          className={`${reportGridTableClass} report-scope-table`}
          aria-label="診断範囲"
        >
          <colgroup>
            <col />
            <col />
            {testProgressValues.map((progress) => (
              <col key={progress} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th colSpan={7}>ベースURL: {origin || "—"}</th>
            </tr>
            <tr>
              <th scope="col" className={methodClass}>
                メソッド
              </th>
              <th scope="col">パス</th>
              {testProgressValues.map((progress) => (
                <th scope="col" key={progress} className={countClass}>
                  {TEST_PROGRESS_LABELS[progress]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {endpoints.map((endpoint) => (
              <tr key={endpoint.id}>
                <td className={methodClass}>{endpoint.method}</td>
                <th scope="row">
                  {origin ? (
                    <a href={`${origin}${endpoint.path}`}>{endpoint.path}</a>
                  ) : (
                    endpoint.path
                  )}
                </th>
                {testProgressValues.map((progress) => (
                  <td key={progress} className={countClass}>
                    {endpoint.progressCounts[progress]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
};

const TestResultsSection: React.FC<{
  scope: ReportAppendixData["scope"];
  testResults: ReportAppendixData["testResults"];
}> = ({ scope, testResults }) => {
  const endpointById = new Map(scope.map((endpoint) => [endpoint.id, endpoint]));
  return (
    <section className="report-section">
      <h2 className={headingClass}>付録 / 実施結果</h2>
      {testResults.map(({ endpointId, items }) => {
        const endpoint = endpointById.get(endpointId);
        const label = endpoint ? endpointLabel(endpoint) : String(endpointId);
        return (
          <TestResultsTable key={endpointId} label={label} items={items}>
            <tr>
              <th colSpan={3} className="report-endpoint-heading">
                {label}
              </th>
            </tr>
          </TestResultsTable>
        );
      })}
    </section>
  );
};

/** 診断観点ごとの進捗と結果の表。children は列見出しの前に置く行 */
const TestResultsTable: React.FC<{
  label: string;
  items: ReportAppendixData["testResults"][number]["items"];
  children?: React.ReactNode;
}> = ({ label, items, children }) => (
  <table className={`${reportGridTableClass} report-results-table`} aria-label={label}>
    <colgroup>
      <col />
      <col />
      <col />
    </colgroup>
    <thead>
      {children}
      <tr>
        <th scope="col">診断観点</th>
        <th scope="col">進捗</th>
        <th scope="col">結果</th>
      </tr>
    </thead>
    <tbody>
      {items.map((item, index) => (
        // The stored order distinguishes repeated perspective names.
        // biome-ignore lint/suspicious/noArrayIndexKey: 静的な一覧
        <tr key={index}>
          <td>{item.perspectiveTitle}</td>
          <td>{TEST_PROGRESS_LABELS[item.progress]}</td>
          <td className={RESULT_TEXT[item.result] ?? ""}>{TEST_RESULT_LABELS[item.result]}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

/** 遷移フローごとに、ステップの番号付きの一覧と診断観点ごとの結果の表を置く */
const FlowsSection: React.FC<{ flows: ReportAppendixData["flows"] }> = ({ flows }) => (
  <section className="report-section">
    <h2 className={headingClass}>付録 / 遷移フロー</h2>
    {flows.map((flow) => (
      <ReportSection key={flow.id} title={flow.name} className="report-flow">
        {flow.steps.length > 0 && (
          <StepList steps={flow.steps} print>
            {(step) => <FlowStepBlock step={step} />}
          </StepList>
        )}
        {flow.items.length > 0 && <TestResultsTable label={flow.name} items={flow.items} />}
      </ReportSection>
    ))}
  </section>
);

/** エンドポイントとロールは、指摘事項の発生箇所と同じ枠で本文の前に置く */
const FlowStepBlock: React.FC<{ step: ReportAppendixData["flows"][number]["steps"][number] }> = ({
  step,
}) => (
  <>
    {(step.endpoint || step.role) && (
      <div className="report-record">
        {step.endpoint && (
          <>
            <strong className="report-record-method">{step.endpoint.method}</strong>
            <div className="report-record-url">{`${step.endpoint.origin}${step.endpoint.path}`}</div>
          </>
        )}
        <dl className="report-record-fields">
          <div>
            <dt>ロール</dt>
            <dd>{step.role?.name ?? "—"}</dd>
          </div>
        </dl>
      </div>
    )}
    {step.content && <ReportHtml markdown={step.content} render={renderStepMarkdown} />}
  </>
);

const AuthzSection: React.FC<{ authz: ReportAppendixData["authz"] }> = ({ authz }) => {
  const cellByKey = new Map(authz.cells.map((cell) => [authzCellKey(cell), cell]));
  const rows = authzRows(authz.endpoints, authz.splitEndpointIds);
  return (
    <section className="report-section">
      <h2 className={headingClass}>付録 / 認可マトリクス</h2>
      {Array.from({ length: Math.ceil(authz.roles.length / 3) }, (_, group) => {
        const roles = authz.roles.slice(group * 3, group * 3 + 3);
        return (
          <table
            key={roles[0]?.id}
            className={`${reportGridTableClass} ${authzTableClass}`}
            aria-label="認可マトリクス"
          >
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  エンドポイント
                </th>
                {roles.map((role) => (
                  <th scope="colgroup" colSpan={2} key={role.id}>
                    {role.name}
                  </th>
                ))}
              </tr>
              <tr>
                {roles.map((role) => (
                  <AuthzSubHeaders key={role.id} />
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={authzRowKey(row)}>
                  <th scope="row">{authzRowLabel(endpointLabel(row.endpoint), row)}</th>
                  {roles.map((role) => {
                    const cell = cellByKey.get(
                      authzCellKey({
                        endpointId: row.endpoint.id,
                        roleId: role.id,
                        target: row.target,
                      }),
                    );
                    const mismatch = isAuthzMismatch(cell);
                    return (
                      <AuthzCells
                        key={role.id}
                        expected={
                          cell?.expected
                            ? AUTHZ_EXPECTATION_LABELS[cell.expected]
                            : AUTHZ_EXPECTATION_UNSET_LABEL
                        }
                        actual={AUTHZ_ACTUAL_LABELS[cell?.actual ?? AuthzActual.UNVERIFIED]}
                        mismatch={mismatch}
                      />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
    </section>
  );
};

const AuthzSubHeaders: React.FC = () => (
  <>
    <th scope="col">期待</th>
    <th scope="col">結果</th>
  </>
);

const AuthzCells: React.FC<{ expected: string; actual: string; mismatch: boolean }> = ({
  expected,
  actual,
  mismatch,
}) => (
  <>
    <td className={mismatch ? mismatchClass : ""}>{expected}</td>
    <td className={mismatch ? mismatchClass : ""}>
      {actual}
      {mismatch && <strong className="block">≠ 不一致</strong>}
    </td>
  </>
);
