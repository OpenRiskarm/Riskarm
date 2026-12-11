import type { ReportAppendix as AppendixData } from "@riskarm/shared";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildReportSetting } from "../../../test/fixtures";
import { ReportAppendix } from "./report-appendix";

const scope = ["https://a.example.com", "https://b.example.com", "https://a.example.com"].map(
  (origin, index) => ({
    id: index + 1,
    origin,
    method: "GET",
    path: `/item/${index + 1}`,
    progressCounts: { NOT_STARTED: 0, WIP: 0, COMPLETED: index + 1, BLOCKED: 0, SKIPPED: 0 },
  }),
);
const emptyAuthz: AppendixData["authz"] = {
  roles: [],
  endpoints: [],
  cells: [],
  splitEndpointIds: [],
};

describe("付録の読み順", () => {
  it("異なるオリジンを分離し、A→B→Aの順序とリンク・件数を保持する", () => {
    const { container } = render(
      <ReportAppendix
        header={buildReportSetting()}
        appendix={{ scope, testResults: [], flows: [], authz: emptyAuthz }}
      />,
    );
    const tables = container.querySelectorAll<HTMLTableElement>(".report-scope-table");
    expect(tables).toHaveLength(3);
    expect(Array.from(tables, (table) => table.tHead?.rows[0]?.textContent)).toEqual(
      scope.map((endpoint) => `ベースURL: ${endpoint.origin}`),
    );
    expect(
      Array.from(container.querySelectorAll(".report-scope-table tbody a"), (link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(scope.map((endpoint) => `${endpoint.origin}${endpoint.path}`));
    expect(
      Array.from(
        container.querySelectorAll(".report-scope-table tbody th"),
        (cell) => cell.textContent,
      ),
    ).toEqual(scope.map((endpoint) => endpoint.path));
    expect(
      Array.from(
        container.querySelectorAll(".report-scope-table tbody tr"),
        (row) => row.textContent,
      ),
    ).toEqual(["GET/item/100100", "GET/item/200200", "GET/item/300300"]);
  });
  it("実施結果の列見出しと対象URLを継続ページでも繰り返す", () => {
    render(
      <ReportAppendix
        header={buildReportSetting()}
        appendix={{
          scope,
          authz: emptyAuthz,
          flows: [],
          testResults: scope.map((endpoint) => ({
            endpointId: endpoint.id,
            items: [
              {
                perspectiveTitle: `診断観点${endpoint.id}`,
                progress: "COMPLETED",
                result: "VULNERABLE",
              },
            ],
          })),
        }}
      />,
    );
    const tables = screen
      .getAllByRole("table")
      .filter((table) => table.classList.contains("report-results-table")) as HTMLTableElement[];
    expect(tables).toHaveLength(3);
    for (const [index, table] of tables.entries()) {
      const endpoint = scope[index];
      if (!endpoint) throw new Error("対象がありません");
      expect(table.tHead).toHaveTextContent(
        `${endpoint.method} ${endpoint.origin}${endpoint.path}`,
      );
      expect(Array.from(table.tHead?.rows[1]?.cells ?? [], (cell) => cell.textContent)).toEqual([
        "診断観点",
        "進捗",
        "結果",
      ]);
      expect(within(table).getByText("脆弱性あり")).toBeInTheDocument();
    }
  });
});
