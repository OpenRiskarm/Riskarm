import {
  AUTHZ_ACTUAL_LABELS,
  AUTHZ_EXPECTATION_LABELS,
  AUTHZ_EXPECTATION_UNSET_LABEL,
  AuthzActual,
  authzCellKey,
  authzRoleLabel,
  authzRowLabel,
  authzRows,
  type DomainReportResponse,
  disableAutolinks,
  endpointLabel,
  escapeMarkdownPunctuation,
  type FindingReportResponse,
  type FlowStep,
  findFindingRefs,
  findingDisplayTitle,
  formatJapaneseDate,
  isAuthzMismatch,
  REPORT_SECTION_LABELS,
  type ReportAppendix,
  type ReportFindingItem,
  type ReportLayout,
  type ReportSection,
  RISK_CRITERIA,
  reportFindingRefTexts,
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
  testProgressValues,
} from "@riskarm/shared";

/**
 * 平文の項目（題名、URL、ロール名など）。プレビューは文字のまま出すので、Markdown の記号や HTML として読まれないよう
 * エスケープする。一覧の項目の中では行頭の記号が入れ子の一覧や引用と読まれるので、行頭の - + と 1. の . も対象にする
 */
const escapeText = (text: string) =>
  escapeMarkdownPunctuation(text)
    .replace(/^(\s*)([-+])/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])/gm, "$1\\$2");

/**
 * URL の部分。エスケープすると自動のリンクが切れるので、<> で区切ったリンクにする。
 * 日本語の文では URL の直後に空白が無いので ASCII の範囲で区切り、GFM と同じく文末の句読点と対応の無い ) を外す
 * （<> はリンクの区切りなので URL に含めない）
 */
const URL_PART = /(https?:\/\/[!-;=?-~]+)/;

function linkUrl(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1];
    if (/[.,:;!?'"*_~<>]/.test(last)) {
      end -= 1;
    } else if (
      last === ")" &&
      (url.slice(0, end).match(/\)/g) ?? []).length > (url.slice(0, end).match(/\(/g) ?? []).length
    ) {
      end -= 1;
    } else {
      break;
    }
  }
  return `<${url.slice(0, end)}>${escapeText(url.slice(end))}`;
}

const plain = (text: string | number) =>
  String(text)
    .split(URL_PART)
    .map((part, i) => (i % 2 === 1 ? linkUrl(part) : escapeText(part)))
    .join("");

/**
 * 表のセル。改行は行の終わりと読まれるので <br> にする。
 * URL の中の | もセルの区切りと読まれるのでエスケープする（GFM は区切りの判定の後で \| を | に戻すので、リンクの表示は変わらない）
 */
const cell = (text: string | number) =>
  plain(text)
    .replace(/(?<!\\)\|/g, "\\|")
    .replace(/\r?\n/g, "<br>");

/**
 * ユーザーが書いた Markdown の欄。閉じていないコードブロックがあると後ろの節までコードブロックとして表示されるので、欄の終わりで閉じる
 * （プレビューは欄ごとに描くので、その欄の中だけで済む）
 */
function closeOpenFence(markdown: string): string {
  let open: string | null = null;
  for (const line of markdown.split("\n")) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) continue;
    const [, marker, rest] = fence;
    if (open === null) {
      // ``` の後ろに ` があれば 1 行のインラインコードで、コードブロックは始まらない
      if (marker[0] === "`" && rest.includes("`")) continue;
      open = marker;
    } else if (marker[0] === open[0] && marker.length >= open.length && rest.trim() === "") {
      open = null;
    }
  }
  return open === null ? markdown : `${markdown}\n${open}`;
}

export function markdownTable(
  headers: readonly string[],
  rows: readonly (readonly (string | number)[])[],
) {
  const line = (cells: readonly (string | number)[]) => `| ${cells.map(cell).join(" | ")} |`;
  return [line(headers), `|${headers.map(() => " --- |").join("")}`, ...rows.map(line)].join("\n");
}

/** 番号付きの一覧。項目の 2 行目以降は、番号の幅（10 番目からは 1 文字広い）だけ字下げして同じ項目に続ける */
const orderedList = (items: readonly string[]) =>
  items
    .map((item, i) => {
      const indent = " ".repeat(String(i + 1).length + 2);
      return `${i + 1}. ${item.replace(/\n/g, `\n${indent}`)}`;
    })
    .join("\n");

/** 中身のある節だけを、空行で区切ってつなぐ */
const blocks = (...parts: (string | false | null | undefined)[]) =>
  parts
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .join("\n\n");

/** 本文の先頭の字下げはコードブロックなどの意味を持つので、末尾の空白だけを除く */
const section = (heading: string, body: string | false | null | undefined) =>
  body && body.trim() !== "" ? `${heading}\n\n${closeOpenFence(body.trimEnd())}` : "";

/**
 * レイアウトごとの前付け（構成の前に置く部分）。プレビューの client の reports/layouts.tsx と対になる。
 * Record なので、レイアウトを追加してここを書き忘れると型エラーになる
 */
const FRONT_MATTER: Record<ReportLayout, (report: DomainReportResponse) => string> = {
  standard: (report) => `# ${plain(report.title)}`,
  cover: (report) =>
    blocks(
      `# ${plain(report.title)}`,
      plain(report.config.author),
      report.generatedOn && formatJapaneseDate(report.generatedOn),
    ),
};

/**
 * ユーザーが書いた Markdown の Finding の参照を、報告書にあれば「タイトル（指摘事項 3）」の文字に、無ければラベルにする。
 * 見出しにアンカーが無いのでリンクにはしない。参照の判定はプレビューと同じ構文の解析で行い、コードの中は対象外。
 * プレビューでは参照のリンクの文字なので、どちらも URL をリンクにしない文字にする
 * （ラベルはリンクの文字の中で URL がリンクにならず、エスケープも効いていた）
 */
function resolveFindingRefs(markdown: string, texts?: ReadonlyMap<number, string>): string {
  let result = "";
  let last = 0;
  for (const ref of findFindingRefs(markdown)) {
    const text = texts?.get(ref.id);
    const replacement =
      text === undefined
        ? escapeBlockMarker(disableAutolinks(ref.label))
        : disableAutolinks(escapeText(text));
    result += markdown.slice(last, ref.from) + separateFromNeighbors(replacement);
    last = ref.to;
  }
  return result + markdown.slice(last);
}

/**
 * ラベルが行頭や一覧・引用の中に来ても、見出し・引用・一覧・コード・区切り線として読まれないようにする
 * （リンクの中では書式にならなかった記号）。行の途中ではエスケープしても表示は変わらない
 */
const escapeBlockMarker = (label: string) =>
  label
    // 4 文字以上の字下げはコードブロックになる。表示では 1 つの空白と同じ
    .replace(/^[ \t]+/, " ")
    .replace(
      /^( ?)(#{1,6}(?=[ \t]|$)|[-+*](?=[ \t]|$)|>|`{3}|~{3}|[-*_=](?=[-*_= \t]*$))/,
      "$1\\$2",
    )
    .replace(/^( ?\d{1,9})([.)])(?=[ \t]|$)/, "$1\\$2");

/**
 * 置き換えた文字が前後の文字とつながって、リンクや画像にならないようにする
 * （定義の無い [参考] の後ろの「(仮) XSS」、「注意!」の後ろの [図](…)）
 */
const separateFromNeighbors = (text: string) =>
  text.replace(/^[[(]/, "\\$&").replace(/(?<!\\)[!\]]$/, "\\$&");

type ResolveRefs = (markdown: string) => string;

/** Finding の Markdown の欄の参照を置き換える */
const withResolvedRefs = <T extends ReportFindingItem>(finding: T, resolve: ResolveRefs): T => ({
  ...finding,
  severityReason: resolve(finding.severityReason),
  feasibilityReason: resolve(finding.feasibilityReason),
  description: resolve(finding.description),
  reproductionSteps: finding.reproductionSteps.map(resolve),
  solutions: resolve(finding.solutions),
  otherRemarks: resolve(finding.otherRemarks),
});

/**
 * 報告書の Markdown の欄の参照を、組み立てる前に置き換える（組み立てた後では、URL や欄の境目をまたいで一致しうる）。
 * 遷移フローの参照は、プレビューと同じくラベルの文字にする
 */
function resolveReportRefs(report: DomainReportResponse): DomainReportResponse {
  const texts = reportFindingRefTexts(report.findings);
  const resolve: ResolveRefs = (markdown) => resolveFindingRefs(markdown, texts);
  return {
    ...report,
    findings: report.findings.map((finding) => withResolvedRefs(finding, resolve)),
    config: {
      ...report.config,
      sections: report.config.sections.map((section) =>
        section.kind === "text" ? { ...section, body: resolve(section.body) } : section,
      ),
    },
    appendix: report.appendix && {
      ...report.appendix,
      flows: report.appendix.flows.map((flow) => ({
        ...flow,
        steps: flow.steps.map((step) => ({ ...step, content: resolveFindingRefs(step.content) })),
      })),
    },
  };
}

/** ドメインの報告書の Markdown。構成とレイアウトはプレビュー（PDF）と同じ順に並べる */
export function domainReportToMarkdown(source: DomainReportResponse): string {
  const report = resolveReportRefs(source);
  const sections = report.config.sections.map((reportSection) =>
    sectionMarkdown(report, reportSection),
  );
  return `${blocks(FRONT_MATTER[report.config.layout](report), ...sections)}\n`;
}

function sectionMarkdown(report: DomainReportResponse, reportSection: ReportSection): string {
  const found = report.findings.filter((f) => !f.notFound);
  const notFound = report.findings.filter((f) => f.notFound);
  switch (reportSection.kind) {
    case "summary":
      return summaryMarkdown(report, found, notFound);
    case "findings":
      // 未検出は一覧表と同じく 1 始まりで採番する（プレビューと同じ）
      return blocks(
        ...[found, notFound].flatMap((group) =>
          group.map((finding, i) =>
            findingMarkdown(finding, i + 1, report.settings.notFoundPrefix),
          ),
        ),
      );
    case "appendix":
      return reportSection.enabled && report.appendix ? appendixMarkdown(report.appendix) : "";
    case "text":
      // 本文が空でも、プレビューと同じく題名は出す
      return blocks(
        `## ${plain(reportSection.title)}`,
        reportSection.body && closeOpenFence(reportSection.body.trimEnd()),
      );
  }
}

/** Finding 単体の報告書の Markdown。他の Finding を含まないので、参照はラベルの文字にする */
export function findingReportToMarkdown(report: FindingReportResponse): string {
  const finding = withResolvedRefs(report.finding, (markdown) => resolveFindingRefs(markdown));
  return `${blocks(`# ${plain(report.title)}`, findingMarkdown(finding, 1, report.settings.notFoundPrefix))}\n`;
}

function summaryMarkdown(
  report: DomainReportResponse,
  found: readonly ReportFindingItem[],
  notFound: readonly ReportFindingItem[],
): string {
  const { domain } = report;
  const prefix = report.settings.notFoundPrefix;
  return blocks(
    `## ${REPORT_SECTION_LABELS.summary}`,
    (domain.startDate || domain.endDate) &&
      section(
        "### 診断期間",
        `${formatJapaneseDate(domain.startDate)} 〜 ${formatJapaneseDate(domain.endDate)}`,
      ),
    section("### 診断対象", markdownTable(["名称", "対象URL"], [[domain.name, domain.url || "-"]])),
    section("### 診断実施項目", orderedList(domain.surveyItems.map(plain))),
    section("### 最も高い危険度", found[0]?.riskLevel ?? "その他"),
    section(
      "### 評価基準",
      markdownTable(
        ["危険度", "概要"],
        RISK_CRITERIA.map(({ level, summary }) => [level, summary]),
      ),
    ),
    found.length > 0 &&
      section(
        "### 検出された脆弱性一覧",
        markdownTable(
          ["番号", "危険度", "被害度", "実現度", "脆弱性内容"],
          found.map((f, i) => [i + 1, f.riskLevel, f.severity, f.feasibility, f.title]),
        ),
      ),
    notFound.length > 0 &&
      section(
        "### 検出されなかった脆弱性一覧",
        markdownTable(
          ["番号", "内容"],
          notFound.map((f, i) => [i + 1, findingDisplayTitle(f, prefix)]),
        ),
      ),
  );
}

/** 1 件の Finding。節はプレビューの FindingReportBlock と同じ順 */
function findingMarkdown(finding: ReportFindingItem, index: number, prefix: string): string {
  const found = !finding.notFound;
  const withRoles = finding.locations.some((location) => location.role !== null);
  const steps = finding.reproductionSteps.filter((step) => step.trim() !== "");
  return blocks(
    `## ${index}. ${plain(findingDisplayTitle(finding, prefix))}`,
    found &&
      markdownTable(
        ["危険度", "被害度", "実現度"],
        [[finding.riskLevel, finding.severity, finding.feasibility]],
      ),
    found && section("### 被害度の理由", finding.severityReason),
    found && section("### 実現度の理由", finding.feasibilityReason),
    finding.locations.length > 0 &&
      section(
        found ? "### 発生箇所" : "### 調査箇所",
        markdownTable(
          ["メソッド", "URL", "パラメータ", ...(withRoles ? ["ロール"] : [])],
          finding.locations.map((location) => [
            location.method,
            `${location.origin}${location.path}`,
            location.parameter,
            ...(withRoles ? [authzRoleLabel(location.role)] : []),
          ]),
        ),
      ),
    finding.flows.length > 0 &&
      section("### 遷移フロー", finding.flows.map((flow) => `- ${plain(flow.name)}`).join("\n")),
    section("### 説明", finding.description),
    section("### 再現手順", orderedList(steps.map(closeOpenFence))),
    found && section("### 対策方法", finding.solutions),
    section("### 補足", finding.otherRemarks),
    section(
      "### 参考文献",
      orderedList(
        finding.references.map((reference) => {
          const label = reference.publisher
            ? `${reference.title}（${reference.publisher}）`
            : reference.title;
          // <> で囲むと、URL の括弧や空白でリンクが切れない
          // リンクの文字の中では URL も自動のリンクにならないので、すべてエスケープする
          return reference.url ? `[${escapeText(label)}](<${reference.url}>)` : plain(label);
        }),
      ),
    ),
  );
}

function appendixMarkdown(appendix: ReportAppendix): string {
  const endpointById = new Map(appendix.scope.map((endpoint) => [endpoint.id, endpoint]));
  const cellByKey = new Map(
    appendix.authz.cells.map((authzCell) => [authzCellKey(authzCell), authzCell]),
  );
  const { roles, endpoints, splitEndpointIds } = appendix.authz;
  const body = blocks(
    appendix.scope.length > 0 &&
      section(
        "### 診断範囲",
        markdownTable(
          ["メソッド", "URL", ...testProgressValues.map((p) => TEST_PROGRESS_LABELS[p])],
          appendix.scope.map((endpoint) => [
            endpoint.method,
            `${endpoint.origin}${endpoint.path}`,
            ...testProgressValues.map((p) => endpoint.progressCounts[p]),
          ]),
        ),
      ),
    appendix.testResults.length > 0 &&
      section(
        "### 実施結果",
        blocks(
          ...appendix.testResults.map(({ endpointId, items }) => {
            const endpoint = endpointById.get(endpointId);
            return section(
              `#### ${plain(endpoint ? endpointLabel(endpoint) : endpointId)}`,
              testResultsTable(items),
            );
          }),
        ),
      ),
    roles.length > 0 &&
      appendix.authz.cells.length > 0 &&
      section(
        "### 認可マトリクス",
        markdownTable(
          [
            "エンドポイント",
            ...roles.flatMap((role) => [`${role.name} 期待`, `${role.name} 結果`]),
          ],
          authzRows(endpoints, splitEndpointIds).map((row) => [
            authzRowLabel(endpointLabel(row.endpoint), row),
            ...roles.flatMap((role) => {
              const authzCell = cellByKey.get(
                authzCellKey({ endpointId: row.endpoint.id, roleId: role.id, target: row.target }),
              );
              const actual = AUTHZ_ACTUAL_LABELS[authzCell?.actual ?? AuthzActual.UNVERIFIED];
              return [
                authzCell?.expected
                  ? AUTHZ_EXPECTATION_LABELS[authzCell.expected]
                  : AUTHZ_EXPECTATION_UNSET_LABEL,
                isAuthzMismatch(authzCell) ? `${actual} ≠ 不一致` : actual,
              ];
            }),
          ]),
        ),
      ),
    appendix.flows.length > 0 &&
      section(
        "### 遷移フロー",
        blocks(
          ...appendix.flows.map((flow) =>
            blocks(
              `#### ${plain(flow.name)}`,
              flow.steps.length > 0 && orderedList(flow.steps.map(flowStepMarkdown)),
              flow.items.length > 0 && testResultsTable(flow.items),
            ),
          ),
        ),
      ),
  );
  return body ? blocks(`## ${REPORT_SECTION_LABELS.appendix}`, body) : "";
}

const testResultsTable = (items: ReportAppendix["testResults"][number]["items"]) =>
  markdownTable(
    ["診断観点", "進捗", "結果"],
    items.map((item) => [
      item.perspectiveTitle,
      TEST_PROGRESS_LABELS[item.progress],
      TEST_RESULT_LABELS[item.result],
    ]),
  );

/** ステップのエンドポイントとロールは、Finding の発生箇所と同じ形の表にして本文の前に置く */
function flowStepMarkdown({ endpoint, role, content }: FlowStep): string {
  return blocks(
    (endpoint || role) &&
      markdownTable(
        ["メソッド", "URL", ...(role ? ["ロール"] : [])],
        [
          [
            endpoint?.method ?? "",
            endpoint ? `${endpoint.origin}${endpoint.path}` : "",
            ...(role ? [role.name] : []),
          ],
        ],
      ),
    closeOpenFence(content.trimEnd()),
  );
}

export { plain as markdownPlainText };
