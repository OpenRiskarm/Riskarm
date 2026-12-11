import {
  DEFAULT_REPORT_HEADER,
  type DomainResponse,
  type FindingListItem,
  type FindingResponse,
  type ReportSetting,
  type SettingsResponse,
  type TestMatrixResponse,
} from "@riskarm/shared";

/** テスト用の Finding の詳細。各テストは確かめる値だけを上書きする */
export const buildFinding = (overrides: Partial<FindingResponse> = {}): FindingResponse => ({
  id: 1,
  title: "XSS脆弱性の検証",
  domainId: 10,
  assignedUserId: 1,
  reviewerUserId: 2,
  status: "WIP",
  notFound: false,
  severity: "中",
  feasibility: "高",
  riskLevel: "高",
  severityReason: "セッションハイジャックの恐れ",
  feasibilityReason: "反射型XSSパラメータが存在",
  testItems: [],
  flows: [],
  locations: [
    {
      endpointId: 1,
      method: "GET",
      origin: "https://example.com",
      path: "/search",
      parameter: "q",
      role: null,
    },
  ],
  description: "**危険なスクリプト**の実行を確認",
  reproductionSteps: ["検索ボックスにpayloadを入力する", "アラートダイアログを確認する"],
  solutions: "HTMLエスケープの徹底",
  otherRemarks: "特記事項なし",
  references: [
    {
      title: "Cross Site Scripting",
      url: "https://owasp.org/www-community/attacks/xss/",
      publisher: "OWASP",
    },
  ],
  version: 2,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T00:00:00.000Z",
  deleted: false,
  deletedAt: null,
  domain: { id: 10, name: "example.com", deleted: false },
  assignedUser: { id: 1, username: "diagnoser", isAdmin: false },
  reviewerUser: { id: 2, username: "reviewer", isAdmin: false },
  ...overrides,
});

/** テスト用の Finding の一覧の行 */
export const buildFindingListItem = (
  overrides: Partial<FindingListItem> = {},
): FindingListItem => ({
  id: 101,
  title: "SQL Injection in Search",
  domainId: 1,
  assignedUserId: 1,
  reviewerUserId: 2,
  status: "WIP",
  notFound: false,
  severity: "重大",
  feasibility: "高",
  riskLevel: "緊急",
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  deleted: false,
  deletedAt: null,
  assignedUser: null,
  reviewerUser: null,
  domain: { id: 1, name: "Portal App", deleted: false },
  ...overrides,
});

/** テスト用のドメイン */
export const buildDomain = (overrides: Partial<DomainResponse> = {}): DomainResponse => ({
  id: 1,
  name: "Production System",
  description: "Important Scope Notes",
  url: "https://prod.example.com",
  startDate: "2026-09-01T00:00:00.000Z",
  endDate: "2026-09-10T00:00:00.000Z",
  surveyItems: ["SQL Injection", "XSS"],
  attributeIds: [],
  createdAt: "2026-09-01T00:00:00.000Z",
  deleted: false,
  deletedAt: null,
  ...overrides,
});

/** テスト用の報告書の設定 */
export const buildReportSetting = (overrides: Partial<ReportSetting> = {}): ReportSetting => ({
  id: 1,
  reportTitle: "脆弱性診断結果_{{domain.name}}",
  notFoundPrefix: "[未検出]",
  ...DEFAULT_REPORT_HEADER,
  ...overrides,
});

/** テスト用のシステム設定 */
export const buildSetting = (overrides: Partial<SettingsResponse> = {}): SettingsResponse => ({
  ...buildReportSetting(),
  reportAuthor: "",
  sessionTtlDays: 7,
  ...overrides,
});

/** テスト用の診断項目のマトリクス。指定しない格子は空 */
export const buildTestMatrix = (
  overrides: Partial<TestMatrixResponse> = {},
): TestMatrixResponse => ({
  endpoints: [],
  perspectives: [],
  cells: [],
  flows: [],
  flowPerspectives: [],
  flowCells: [],
  ...overrides,
});
