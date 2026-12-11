export const FindingStatus = {
  NOT_STARTED: "NOT_STARTED",
  WIP: "WIP",
  COMPLETED: "COMPLETED",
  REVIEWED: "REVIEWED",
} as const;
export type FindingStatus = (typeof FindingStatus)[keyof typeof FindingStatus];
export const findingStatusValues = Object.values(FindingStatus) as [
  FindingStatus,
  ...FindingStatus[],
];

export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  [FindingStatus.NOT_STARTED]: "未着手",
  [FindingStatus.WIP]: "診断中",
  [FindingStatus.COMPLETED]: "レビュー待ち",
  [FindingStatus.REVIEWED]: "レビュー完了",
};

export const Severity = {
  CRITICAL: "重大",
  HIGH: "高",
  MEDIUM: "中",
  LOW: "低",
  OTHER: "その他",
} as const;
export type Severity = (typeof Severity)[keyof typeof Severity];
export const severityValues = Object.values(Severity) as [Severity, ...Severity[]];

export const Feasibility = {
  HIGH: "高",
  MEDIUM: "中",
  LOW: "低",
  IMPOSSIBLE: "不可",
} as const;
export type Feasibility = (typeof Feasibility)[keyof typeof Feasibility];
export const feasibilityValues = Object.values(Feasibility) as [Feasibility, ...Feasibility[]];

export const RiskLevel = {
  URGENT: "緊急",
  HIGH: "高",
  MEDIUM: "中",
  LOW: "低",
  OTHER: "その他",
} as const;
export type RiskLevel = (typeof RiskLevel)[keyof typeof RiskLevel];
export const riskLevelValues = Object.values(RiskLevel) as [RiskLevel, ...RiskLevel[]];

/** 一覧で未検出の Finding・テンプレートの危険度の欄に出す値。危険度の検索欄でも選べる */
export const NOT_FOUND_RISK_LEVEL = "未検出";
export const riskLevelFilterValues = [...riskLevelValues, NOT_FOUND_RISK_LEVEL] as const;
export type RiskLevelFilter = (typeof riskLevelFilterValues)[number];

/** 診断項目の作業の進み具合。検査結果（TestResult）とは独立に管理する */
export const TestProgress = {
  NOT_STARTED: "NOT_STARTED",
  WIP: "WIP",
  COMPLETED: "COMPLETED",
  BLOCKED: "BLOCKED",
  SKIPPED: "SKIPPED",
} as const;
export type TestProgress = (typeof TestProgress)[keyof typeof TestProgress];
export const testProgressValues = Object.values(TestProgress) as [TestProgress, ...TestProgress[]];

export const TEST_PROGRESS_LABELS: Record<TestProgress, string> = {
  [TestProgress.NOT_STARTED]: "未着手",
  [TestProgress.WIP]: "診断中",
  [TestProgress.COMPLETED]: "完了",
  [TestProgress.BLOCKED]: "実施不可",
  [TestProgress.SKIPPED]: "対象外",
};

export const TestResult = {
  UNDETERMINED: "UNDETERMINED",
  PASSED: "PASSED",
  SUSPICIOUS: "SUSPICIOUS",
  VULNERABLE: "VULNERABLE",
} as const;
export type TestResult = (typeof TestResult)[keyof typeof TestResult];
export const testResultValues = Object.values(TestResult) as [TestResult, ...TestResult[]];

export const TEST_RESULT_LABELS: Record<TestResult, string> = {
  [TestResult.UNDETERMINED]: "未判定",
  [TestResult.PASSED]: "問題なし",
  [TestResult.SUSPICIOUS]: "要確認",
  [TestResult.VULNERABLE]: "脆弱性あり",
};

export const AuthzExpectation = {
  ALLOW: "ALLOW",
  DENY: "DENY",
} as const;
export type AuthzExpectation = (typeof AuthzExpectation)[keyof typeof AuthzExpectation];
export const authzExpectationValues = Object.values(AuthzExpectation) as [
  AuthzExpectation,
  ...AuthzExpectation[],
];

export const AUTHZ_EXPECTATION_LABELS: Record<AuthzExpectation, string> = {
  [AuthzExpectation.ALLOW]: "許可",
  [AuthzExpectation.DENY]: "拒否",
};

export const AuthzActual = {
  ALLOW: "ALLOW",
  DENY: "DENY",
  UNVERIFIED: "UNVERIFIED",
} as const;
export type AuthzActual = (typeof AuthzActual)[keyof typeof AuthzActual];
export const authzActualValues = Object.values(AuthzActual) as [AuthzActual, ...AuthzActual[]];

export const AUTHZ_ACTUAL_LABELS: Record<AuthzActual, string> = {
  [AuthzActual.ALLOW]: "許可",
  [AuthzActual.DENY]: "拒否",
  [AuthzActual.UNVERIFIED]: "未確認",
};

/** 認可のセルで操作するデータの持ち主。OTHER は ID でデータを指定するエンドポイントだけ */
export const AuthzTarget = {
  OWN: "OWN",
  OTHER: "OTHER",
} as const;
export type AuthzTarget = (typeof AuthzTarget)[keyof typeof AuthzTarget];
export const authzTargetValues = Object.values(AuthzTarget) as [AuthzTarget, ...AuthzTarget[]];

export const AUTHZ_TARGET_LABELS: Record<AuthzTarget, string> = {
  [AuthzTarget.OWN]: "自分のデータ",
  [AuthzTarget.OTHER]: "他の利用者のデータ",
};

/** エンドポイントの登録方法 */
export const EndpointSource = {
  MANUAL: "manual",
  OPENAPI: "openapi",
  HAR: "har",
  BURP: "burp",
  POSTMAN: "postman",
} as const;
export type EndpointSource = (typeof EndpointSource)[keyof typeof EndpointSource];
export const endpointSourceValues = Object.values(EndpointSource) as [
  EndpointSource,
  ...EndpointSource[],
];

export const ENDPOINT_SOURCE_LABELS: Record<EndpointSource, string> = {
  [EndpointSource.MANUAL]: "手動",
  [EndpointSource.OPENAPI]: "OpenAPI",
  [EndpointSource.HAR]: "HAR",
  [EndpointSource.BURP]: "Burp Suite",
  [EndpointSource.POSTMAN]: "Postman",
};

/** 意味的ソートと選択肢の並びに使う HTTP メソッドの順序 */
export const httpMethodValues = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "TRACE",
  "CONNECT",
] as const;

export const ParameterLocation = {
  PATH: "path",
  QUERY: "query",
  HEADER: "header",
  COOKIE: "cookie",
  BODY: "body",
} as const;
export type ParameterLocation = (typeof ParameterLocation)[keyof typeof ParameterLocation];
export const parameterLocationValues = Object.values(ParameterLocation) as [
  ParameterLocation,
  ...ParameterLocation[],
];

export const PARAMETER_LOCATION_LABELS: Record<ParameterLocation, string> = {
  [ParameterLocation.PATH]: "パス",
  [ParameterLocation.QUERY]: "クエリ",
  [ParameterLocation.HEADER]: "ヘッダー",
  [ParameterLocation.COOKIE]: "Cookie",
  [ParameterLocation.BODY]: "ボディ",
};

/** 診断観点の対象。診断項目はエンドポイント × ENDPOINT の診断観点、遷移フロー × FLOW の診断観点で作る */
export const PerspectiveTarget = {
  ENDPOINT: "ENDPOINT",
  FLOW: "FLOW",
} as const;
export type PerspectiveTarget = (typeof PerspectiveTarget)[keyof typeof PerspectiveTarget];
export const perspectiveTargetValues = Object.values(PerspectiveTarget) as [
  PerspectiveTarget,
  ...PerspectiveTarget[],
];

export const PERSPECTIVE_TARGET_LABELS: Record<PerspectiveTarget, string> = {
  [PerspectiveTarget.ENDPOINT]: "エンドポイント",
  [PerspectiveTarget.FLOW]: "遷移フロー",
};

/** ドメイン報告書のレイアウト。追加したら client の reports/layouts.tsx と server の reports/markdown.ts にも実装する */
export const reportLayoutValues = ["standard", "cover"] as const;
export type ReportLayout = (typeof reportLayoutValues)[number];

export const REPORT_LAYOUT_LABELS: Record<ReportLayout, string> = {
  standard: "標準",
  cover: "表紙付き",
};
