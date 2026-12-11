import {
  authzRowLabel,
  DEFAULT_REPORT_HEADER,
  DEFAULT_REPORT_SECTIONS,
  type DomainReportResponse,
  findingRefMarkdown,
  type ReportFindingItem,
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
} from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { domainReportToMarkdown, findingReportToMarkdown } from "./markdown";

const finding = (overrides: Partial<ReportFindingItem>): ReportFindingItem => ({
  id: 1,
  title: "検索における SQL インジェクション",
  domainId: 1,
  assignedUserId: null,
  reviewerUserId: null,
  status: "REVIEWED",
  notFound: false,
  severity: "重大",
  feasibility: "高",
  riskLevel: "緊急",
  severityReason: "",
  feasibilityReason: "",
  description: "説明の本文",
  reproductionSteps: ["検索欄に `'` を入力する", "エラーを確認する\n![](/api/attachments/a.png)"],
  solutions: "",
  otherRemarks: "",
  references: [],
  locations: [
    {
      endpointId: 1,
      method: "GET",
      origin: "https://example.com",
      path: "/search",
      parameter: "q|x",
      role: null,
    },
  ],
  flows: [],
  ...overrides,
});

const report: DomainReportResponse = {
  title: "脆弱性診断結果_Example",
  domain: {
    id: 1,
    name: "Example",
    description: "",
    url: "https://example.com",
    startDate: "2026-09-01",
    endDate: "2026-09-10",
    surveyItems: [],
  },
  findings: [finding({}), finding({ id: 2, title: "CSRF", notFound: true, locations: [] })],
  settings: { id: 1, reportTitle: "", notFoundPrefix: "[未検出]", ...DEFAULT_REPORT_HEADER },
  config: { layout: "standard", author: "", sections: DEFAULT_REPORT_SECTIONS },
  appendix: null,
};

const headings = (markdown: string) => markdown.split("\n").filter((line) => /^#{1,2} /.test(line));

describe("domainReportToMarkdown", () => {
  it("構成の順に節を並べ、付録が無ければ付録を出さない", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      config: {
        ...report.config,
        sections: [
          { kind: "findings" },
          { kind: "text", title: "はじめに", body: "本文です。", pageBreakBefore: true },
          { kind: "summary" },
          { kind: "appendix", enabled: true, flows: true },
        ],
      },
    });
    expect(headings(markdown)).toEqual([
      "# 脆弱性診断結果\\_Example",
      "## 1. 検索における SQL インジェクション",
      "## 1. \\[未検出\\] CSRF",
      "## はじめに",
      "## 概要",
    ]);
    expect(markdown).toContain("本文です。");
  });

  it("表のセルの | と改行をエスケープし、再現手順は番号付きの一覧にする", () => {
    const markdown = domainReportToMarkdown(report);
    expect(markdown).toContain("| GET | <https://example.com/search> | q\\|x |");
    expect(markdown).toContain(
      "1. 検索欄に `'` を入力する\n2. エラーを確認する\n   ![](/api/attachments/a.png)",
    );
  });

  it("表紙付きでは、題名の下に作成者と作成日を置く", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      config: { ...report.config, layout: "cover", author: "株式会社サンプル" },
      generatedOn: "2026-10-08",
    });
    expect(
      markdown.startsWith("# 脆弱性診断結果\\_Example\n\n株式会社サンプル\n\n2026年10月8日\n"),
    ).toBe(true);
  });
});

describe("遷移フロー", () => {
  it("付録の遷移フローは、ステップのエンドポイントとロールの表と本文を同じ番号の項目に置き、結果の表を続ける", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      appendix: {
        scope: [],
        testResults: [],
        authz: { roles: [], endpoints: [], cells: [], splitEndpointIds: [] },
        flows: [
          {
            id: 1,
            name: "購入",
            steps: [
              {
                content: "```\nPOST /cart",
                endpoint: {
                  id: 1,
                  method: "POST",
                  origin: "https://example.com",
                  path: "/cart",
                  deleted: false,
                },
                role: { id: 1, name: "一般", deleted: false },
              },
              { content: "メールを受信する", endpoint: null, role: null },
            ],
            items: [{ perspectiveTitle: "リプレイ", progress: "COMPLETED", result: "PASSED" }],
          },
          { id: 2, name: "*退会*", steps: [], items: [] },
        ],
      },
    });
    expect(markdown).toContain(
      [
        "## 付録",
        "### 遷移フロー",
        "#### 購入",
        [
          "1. | メソッド | URL | ロール |",
          "   | --- | --- | --- |",
          "   | POST | <https://example.com/cart> | 一般 |",
          "   ",
          "   ```",
          "   POST /cart",
          "   ```",
          "2. メールを受信する",
        ].join("\n"),
        `| 診断観点 | 進捗 | 結果 |\n| --- | --- | --- |\n| リプレイ | ${TEST_PROGRESS_LABELS.COMPLETED} | ${TEST_RESULT_LABELS.PASSED} |`,
        "#### \\*退会\\*",
      ].join("\n\n"),
    );
  });

  it("Finding には紐づけた遷移フローの名前を発生箇所の後に並べる", () => {
    const markdown = findingReportToMarkdown({
      title: "報告書",
      finding: {
        ...finding({
          flows: [
            { id: 1, name: "購入" },
            { id: 2, name: "退会" },
          ],
        }),
        deleted: false,
        domain: report.domain,
      },
      settings: report.settings,
    });
    expect(markdown).toContain("### 遷移フロー\n\n- 購入\n- 退会\n\n### 説明");
  });
});

describe("付録の認可マトリクス", () => {
  it("分割したエンドポイントは、自分のデータと他の利用者のデータの 2 行にする", () => {
    const endpoint = { id: 1, method: "PUT", origin: "https://example.com", path: "/users/1" };
    const markdown = domainReportToMarkdown({
      ...report,
      config: { ...report.config, sections: [{ kind: "appendix", enabled: true, flows: true }] },
      appendix: {
        scope: [],
        testResults: [],
        flows: [],
        authz: {
          roles: [{ id: 1, name: "一般" }],
          endpoints: [endpoint, { ...endpoint, id: 2, path: "/users" }],
          cells: [
            { endpointId: 1, roleId: 1, target: "OWN", expected: "ALLOW", actual: "ALLOW" },
            { endpointId: 1, roleId: 1, target: "OTHER", expected: "DENY", actual: "ALLOW" },
          ],
          splitEndpointIds: [1],
        },
      },
    });
    // 対象ごとのセルを引き、分割していない行は対象を付けない
    const row = (label: string) =>
      markdown.split("\n").find((line) => line.startsWith(`| ${label} |`));
    const url = "PUT <https://example.com/users/1>";
    expect(row(authzRowLabel(url, { target: "OWN", split: true }))).toContain("| 許可 | 許可 |");
    expect(row(authzRowLabel(url, { target: "OTHER", split: true }))).toContain("| 拒否 | 許可");
    expect(row("PUT <https://example.com/users>")).toContain("| 未設定 | 未確認 |");
  });
});

describe("Markdown の安全な組み立て", () => {
  it("平文の項目は Markdown や HTML として読まれないようエスケープする", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [finding({ title: "<img src=x> *強調* [a](b)", locations: [] })],
    });
    expect(markdown).toContain("## 1. \\<img src=x\\> \\*強調\\* \\[a\\](b)");
    expect(markdown).toContain("| 1 | 緊急 | 重大 | 高 | \\<img src=x\\> \\*強調\\* \\[a\\](b) |");
  });

  it("10 番目以降の手順の続きの行は、番号の幅に合わせて字下げする", () => {
    const steps = Array.from({ length: 10 }, (_, i) => `手順${i + 1}\n続き`);
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [finding({ reproductionSteps: steps })],
    });
    expect(markdown).toContain("9. 手順9\n   続き\n10. 手順10\n    続き");
  });

  it("行頭で一覧や見出しと読まれる記号と、見出しの末尾の # もエスケープする", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      domain: { ...report.domain, surveyItems: ["- 項目", "1. 番号", "> 引用"] },
      findings: [finding({ title: "Foo #", locations: [] })],
    });
    expect(markdown).toContain("1. \\- 項目\n2. 1\\. 番号\n3. \\> 引用");
    expect(markdown).toContain("## 1. Foo \\#");
  });

  it("URL はエスケープせず、自動のリンクのまま読めるようにする", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      domain: { ...report.domain, url: "https://example.com/#/a_b?x=1&y=2" },
    });
    expect(markdown).toContain("| Example | <https://example.com/#/a_b?x=1&y=2> |");
  });

  it("表のセルの URL の | は、リンクの表示を変えずにセルの区切りと読まれないようにする", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      domain: { ...report.domain, url: "https://example.com/a|b" },
    });
    expect(markdown).toContain("| Example | <https://example.com/a\\|b> |");
  });

  it("URL の直後の全角の文字や文末の句読点はリンクに含めない", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      domain: {
        ...report.domain,
        surveyItems: ["詳細（https://example.com/a）を参照。", "(https://a.com/x)."],
      },
    });
    expect(markdown).toContain(
      "1. 詳細（<https://example.com/a>）を参照。\n2. (<https://a.com/x>).",
    );
  });

  it("参考文献のリンクの文字は、URL を含めてすべてエスケープする", () => {
    const markdown = findingReportToMarkdown({
      title: "報告書",
      finding: {
        ...finding({
          references: [{ title: "https://a.com/*x*]", url: "https://a.com/", publisher: "" }],
        }),
        deleted: false,
        domain: report.domain,
      },
      settings: report.settings,
    });
    expect(markdown).toContain("1. [https://a.com/\\*x\\*\\]](<https://a.com/>)");
  });

  it("1 行のインラインコードはコードブロックの開始と見なさない", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [finding({ description: "```code``` を送る" })],
    });
    expect(markdown).toContain("### 説明\n\n```code``` を送る\n\n###");
  });

  it("本文が空の文章も題名を出す", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      config: {
        ...report.config,
        sections: [
          ...report.config.sections,
          { kind: "text", title: "おわりに", body: "", pageBreakBefore: false },
        ],
      },
    });
    expect(markdown.trimEnd().endsWith("## おわりに")).toBe(true);
  });

  it("閉じていないコードブロックは、その欄の終わりで閉じる", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [finding({ description: "```js\nalert(1)", solutions: "対策" })],
    });
    expect(markdown).toContain("```js\nalert(1)\n```\n\n### 再現手順");
  });
});

describe("Finding の参照", () => {
  it("報告書にある Finding は今のタイトルと番号の文字に、無ければラベルにする", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [
        finding({ description: "[旧題](finding:2) と [消えた\\_題](finding:9)" }),
        finding({ id: 2, title: "CSRF_token", notFound: true, locations: [] }),
      ],
    });
    expect(markdown).toContain("CSRF\\_token（未検出の指摘 1） と 消えた\\_題");
  });

  it("置き換えた文字は前後の文字とつながってリンクや画像にならず、表の中でも列を分けない", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [
        finding({
          description:
            "[参考][x](finding:2) を参照\n\n[注意!](finding:9)[図](https://x.test/a.png)\n\n| a | b |\n| --- | --- |\n| [x](finding:2) | c |",
        }),
        finding({ id: 2, title: "(仮) https://x.com/?a|b", notFound: true, locations: [] }),
      ],
    });
    const resolved = "\\(仮) https\\://x.com/?a\\|b（未検出の指摘 1）";
    expect(markdown).toContain(`[参考]${resolved} を参照`);
    expect(markdown).toContain("注意\\![図](https://x.test/a.png)");
    expect(markdown).toContain(`| ${resolved} | c |`);
  });

  it("ユーザーが書いた欄だけを置き換え、コード・URL・遷移フローの参照は解決しない", () => {
    const markdown = domainReportToMarkdown({
      ...report,
      findings: [
        finding({
          description: "`[コード](finding:2)` と <finding:2>",
          locations: [
            {
              endpointId: 1,
              method: "GET",
              origin: "https://example.com",
              path: "/a[x](finding:2)",
              parameter: "",
              role: null,
            },
          ],
        }),
        finding({ id: 2, title: "CSRF", notFound: true, locations: [] }),
      ],
      appendix: {
        scope: [],
        testResults: [],
        flows: [
          {
            id: 1,
            name: "購入",
            steps: [{ content: "[フローの題](finding:2)", endpoint: null, role: null }],
            items: [],
          },
        ],
        authz: { roles: [], endpoints: [], cells: [], splitEndpointIds: [] },
      },
    });
    expect(markdown).toContain("`[コード](finding:2)` と CSRF（未検出の指摘 1）");
    expect(markdown).toContain("<https://example.com/a[x](finding:2)>");
    expect(markdown).toContain("フローの題");
    expect(markdown).not.toContain("フローの題](finding:2)");
  });

  it("Finding 単体の報告書は他の Finding を含まないので、ラベルにする", () => {
    const markdown = findingReportToMarkdown({
      title: "脆弱性診断結果_Example",
      finding: {
        ...finding({ description: "[旧題](finding:2)" }),
        deleted: false,
        domain: report.domain,
      },
      settings: report.settings,
    });
    expect(markdown).toContain("\n旧題\n");
  });

  it("ラベルの URL は、文字のまま書き出してエスケープを URL に含めない", () => {
    const markdown = findingReportToMarkdown({
      title: "脆弱性診断結果_Example",
      finding: {
        ...finding({
          description: `${findingRefMarkdown(9, "https://example.com/search?q=1&page=2 の XSS")} を参照`,
        }),
        deleted: false,
        domain: report.domain,
      },
      settings: report.settings,
    });
    expect(markdown).toContain("https\\://example.com/search?q=1\\&page=2 の XSS を参照");
  });

  it("ラベルが行頭や一覧・引用の中に来ても、一覧や見出しとして読まれないようにする", () => {
    const markdown = findingReportToMarkdown({
      title: "脆弱性診断結果_Example",
      finding: {
        ...finding({
          description:
            "[1. 管理画面](finding:3) と同じ\n[- 補足](finding:4) と [# 中](finding:5)\n\n- [1. 項目](finding:6)\n\n> [# 引用](finding:7)\n\n[ # 字下げ](finding:8) 本文\n\n[```](finding:8) 後\n\n前文\n[---](finding:8)\n\n[     コード](finding:8)",
        }),
        deleted: false,
        domain: report.domain,
      },
      settings: report.settings,
    });
    expect(markdown).toContain("1\\. 管理画面 と同じ\n\\- 補足 と \\# 中");
    expect(markdown).toContain("- 1\\. 項目");
    expect(markdown).toContain("> \\# 引用");
    expect(markdown).toContain("\n \\# 字下げ 本文\n");
    expect(markdown).toContain("\n\\``` 後\n");
    expect(markdown).toContain("前文\n\\---");
    expect(markdown).toContain("\n コード");
  });
});

describe("findingReportToMarkdown", () => {
  it("報告書の題名の下に Finding を 1 件置く", () => {
    const markdown = findingReportToMarkdown({
      title: "脆弱性診断結果_Example",
      finding: { ...finding({}), deleted: false, domain: report.domain },
      settings: report.settings,
    });
    expect(headings(markdown)).toEqual([
      "# 脆弱性診断結果\\_Example",
      "## 1. 検索における SQL インジェクション",
    ]);
  });
});
