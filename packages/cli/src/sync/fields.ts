import {
  AUTHZ_ACTUAL_LABELS,
  AUTHZ_EXPECTATION_LABELS,
  AUTHZ_TARGET_LABELS,
  DEFAULT_FEASIBILITY,
  DEFAULT_SEVERITY,
  ENDPOINT_SOURCE_LABELS,
  FINDING_STATUS_LABELS,
  feasibilityValues,
  PERSPECTIVE_TARGET_LABELS,
  parameterLocationValues,
  REPORT_CONFIG_LIMITS,
  REPORT_LAYOUT_LABELS,
  REPORT_SECTION_LABELS,
  riskLevelValues,
  severityValues,
  TEST_PROGRESS_LABELS,
  TEST_RESULT_LABELS,
} from "@riskarm/shared";

// 同期先のファイルの項目の説明。名前と列挙値は画面の表示名と対応させ、エージェントが値を選べるようにする

/** 値（表示名）の一覧にする。例: "COMPLETED（完了）、BLOCKED（実施不可）" */
const withLabels = (labels: Record<string, string>) =>
  Object.entries(labels)
    .map(([value, label]) => `${value}（${label}）`)
    .join("、");

const USER_ID = "users.yaml の ID";
const ATTRIBUTE_IDS = "属性の ID の一覧（attributes/ のファイルの ID）";
const REFERENCES =
  "参考文献の一覧。title（必須）、url（必ず書く。無ければ空文字）、publisher（発行元。省略可）";

/** Finding とテンプレートに共通する本文の項目 */
const findingContent = {
  title: "タイトル",
  notFound: "true なら、発見されなかった脆弱性として扱う（一部の項目は報告書で使わない）",
  severity: `被害度。${severityValues.join("、")} のいずれか`,
  feasibility: `実現度。${feasibilityValues.join("、")} のいずれか`,
  severityReason: "被害度の理由",
  feasibilityReason: "実現度の理由",
  description: "説明（Markdown）",
  reproductionSteps: "再現手順（Markdown）。区切りの行 1 つが 1 手順",
  solutions: "対策方法（Markdown）",
  otherRemarks: "補足（Markdown）",
  references: REFERENCES,
};

/** 種類の名前（Kind.name）→ 項目名 → 説明 */
export const FIELD_DESCRIPTIONS: Record<string, Record<string, string>> = {
  finding: {
    ...findingContent,
    status: `進捗。${withLabels(FINDING_STATUS_LABELS)}。この順に進み、何段階でも一度に変えられる。COMPLETED から REVIEWED へはレビュアーだけ、REVIEWED からの差し戻しは担当者かレビュアー、それ以外は担当者だけが変更できる（管理者の APIトークンはどの段階も変更できる）。新規のファイルにも書ける（作成したユーザーが担当者なので、管理者でない APIトークンでは COMPLETED まで）`,
    assignedUserId: `担当者（${USER_ID}）。変更は管理者の APIトークンが要る。新規のファイルで省略すると、作成したユーザーが担当者になる`,
    reviewerUserId: `レビュアー（${USER_ID}）。null で外す。担当者か管理者の APIトークンだけが変更でき、担当者自身は指定できない`,
    locations: `発生箇所の一覧。endpointId は同じドメインのエンドポイントの ID、parameter はパラメータ名（省略可）、roleId は同じドメインのロールの ID（省略可）、target はセルの対象（${withLabels(AUTHZ_TARGET_LABELS)}。省略すると OWN。OTHER は roleId が必要で、OWN と OTHER に分けたエンドポイントだけ）。roleId 付きの発生箇所は認可マトリクスのセルに紐づく。新規のファイルで省略すると、testItemIds の診断項目のエンドポイントが発生箇所になる`,
    testItemIds:
      "紐づける診断項目の ID の一覧（同じドメインのもの。診断観点が違ってもよく、遷移フローの診断項目も紐づけられる）",
    flowIds:
      "紐づける遷移フローの ID の一覧（同じドメインのもの）。並びは書いた順。新規のファイルで省略すると、testItemIds の診断項目の遷移フローが紐づく",
    createdAt: "作成日時",
    riskLevel: `危険度（${riskLevelValues.join("、")}）。被害度と実現度から決まる。notFound が true の Finding では使わない`,
  },
  template: {
    ...findingContent,
    category: "分類（テンプレートの選択でまとめて表示する。診断観点の分類に合わせる）",
    attributeIds: `${ATTRIBUTE_IDS}。空ならどのドメインにも該当し、属性があればドメインの属性と 1 つでも重なるときに該当する`,
  },
  domain: {
    name: "ドメイン名",
    description: "説明",
    url: "診断対象の URL（http(s)）",
    startDate: "診断の開始日（YYYY-MM-DD）",
    endDate: "診断の終了日（YYYY-MM-DD）",
    surveyItems: "診断実施項目の名前の一覧",
    attributeIds: ATTRIBUTE_IDS,
    reportLayout: `報告書のレイアウト。${withLabels(REPORT_LAYOUT_LABELS)}。新規のファイルには書けない`,
    reportAuthor:
      "報告書の表紙の作成者。null か空文字ならシステム設定の作成者を使う。新規のファイルには書けない",
    reportSections: `報告書の構成。並びが報告書のページの順。kind が summary（${REPORT_SECTION_LABELS.summary}）、findings（${REPORT_SECTION_LABELS.findings}）、appendix（${REPORT_SECTION_LABELS.appendix}。enabled が false なら報告書に含めない。flows が true なら、指摘の遷移フロー名と付録の遷移フローの節を載せる。省略すると false）の要素はちょうど 1 つずつ置く。text（${REPORT_SECTION_LABELS.text}）は ${REPORT_CONFIG_LIMITS.textSections} 件まで、どの位置にも置ける。text の要素には title（題名。${REPORT_CONFIG_LIMITS.textTitle} 文字以内）、body（本文。Markdown、${REPORT_CONFIG_LIMITS.textBody} 文字以内）、pageBreakBefore（true なら前で改ページする）をすべて書く。新規のファイルには書けない`,
    createdAt: "作成日時",
  },
  endpoint: {
    method: "HTTP メソッド（GET、POST など）",
    origin: "オリジン（https://example.com など）。空ならドメインの URL のオリジンを使う",
    path: "パス（/users/{id} など）",
    parameters: `パラメータの一覧。name は名前、in は ${parameterLocationValues.join("、")} のいずれか、required は必須なら true（省略すると false）`,
    assigneeUserId: `担当者（${USER_ID}）。null で担当を外す。新規のファイルで省略すると未割当になる。診断項目の担当者は変わらない（変えるときは riskarm api で送る）`,
    authzSplit:
      "true なら、認可マトリクスでこのエンドポイントを OWN（自分のデータ）と OTHER（他の利用者のデータ）の行に分ける。true にして送信すると OTHER のセルのファイルが作られる。OTHER の発生箇所を持つ Finding があると false に戻せない",
    description: "説明",
    source: `登録の方法。${withLabels(ENDPOINT_SOURCE_LABELS)}`,
  },
  flow: {
    name: "遷移フローの名前（購入、パスワードリセットなど）",
    steps:
      "ステップの一覧。並びは手順の順。content は操作の内容（Markdown）、endpointId は同じドメインのエンドポイントの ID（メールの受信のようにリクエストの無いステップは省略）、roleId は操作するロールの ID（省略可）",
    description: "説明（Markdown）",
  },
  testItem: {
    progress: `進捗。${withLabels(TEST_PROGRESS_LABELS)}`,
    result: `結果。${withLabels(TEST_RESULT_LABELS)}`,
    assigneeUserId: `担当者（${USER_ID}）。null で担当を外す`,
    note: "メモ（Markdown）",
    endpointId: "対象のエンドポイントの ID。遷移フローの診断項目は null",
    flowId: "対象の遷移フローの ID。エンドポイントの診断項目は null",
    perspectiveId: "診断観点の ID",
  },
  role: {
    name: "ロールの名前",
    sortOrder:
      "認可マトリクスでの並び順（小さいほど先）。sortOrder を書いて送信すると、サーバーはドメインのロールすべてを 0 からの連番に振り直す。移す先にあるロールの値を書くと、その位置に移る（先頭に移すには 0、最後に移すには最後のロールの値を書く）。新規のファイルで省略すると最後になる",
  },
  authzCell: {
    expected: `期待。${withLabels(AUTHZ_EXPECTATION_LABELS)}。null で未設定`,
    actual: `結果。${withLabels(AUTHZ_ACTUAL_LABELS)}`,
    note: "メモ",
  },
  credential: {
    username: "診断用アカウントのユーザー名",
    password: "パスワード",
    roleId: "このアカウントのロールの ID。null でロールなし",
    userIds: `このアカウントの使用者の一覧（${USER_ID}）`,
    note: "メモ",
  },
  scanRun: {
    tool: "ツール名（nuclei など）。同じツールは既存のスキャン記録の表記に揃える",
    executedAt: "実行日時（ISO 8601、タイムゾーン付き。例: 2026-10-01T09:00:00+09:00）",
    endpointIds: "対象エンドポイントの ID の一覧",
    command: "実行したコマンド",
    note: "メモ（Markdown）",
    createdByUserId: `記録したユーザー（${USER_ID}）`,
    files: "添付したスキャン結果のファイル",
  },
  perspective: {
    title: "タイトル",
    category: "分類",
    target: `診断項目の対象。${withLabels(PERSPECTIVE_TARGET_LABELS)}。省略すると ENDPOINT。作成後は変えられない`,
    domainId:
      "この診断観点を使えるドメインの ID。null か省略ですべてのドメインで使える。作成後は変えられない",
    appliesToMethods:
      "対象の HTTP メソッド。空ならすべてのメソッド。target が ENDPOINT のときだけ使う",
    attributeIds: `${ATTRIBUTE_IDS}。空ならどのドメインにも該当する`,
    defaultTemplateId: "この診断観点から Finding を作るときの既定のテンプレートの ID",
    sortOrder: "一覧での並び順（小さいほど先）",
    references: REFERENCES,
    description: "診断観点の説明（Markdown）",
    procedure: "確認方法（Markdown）",
    remediation: "対策方法（Markdown）",
  },
  attribute: {
    name: "属性の名前（AWS、LLM など）",
  },
};

const findingContentTemplate = {
  title: "",
  notFound: false,
  severity: DEFAULT_SEVERITY,
  feasibility: DEFAULT_FEASIBILITY,
  references: [],
  severityReason: "",
  feasibilityReason: "",
  description: "",
  reproductionSteps: [],
  solutions: "",
  otherRemarks: "",
};

/**
 * riskarm new が書く、新規のファイルの項目と最初の値。種類の名前（Kind.name）で引く。
 * 新規のファイルに書ける項目のうち、主なものを並べる。ここに無い種類はファイルから作成できない
 */
export const NEW_FILE_FIELDS: Record<string, Record<string, unknown>> = {
  finding: {
    ...findingContentTemplate,
    status: "NOT_STARTED",
    reviewerUserId: null,
    // locations と flowIds は、省略すると testItemIds の診断項目から決まるので並べない
    testItemIds: [],
  },
  template: { ...findingContentTemplate, category: "", attributeIds: [] },
  domain: { name: "", url: "", surveyItems: [], attributeIds: [], description: "" },
  endpoint: {
    method: "GET",
    origin: "",
    path: "",
    parameters: [],
    assigneeUserId: null,
    authzSplit: false,
    description: "",
  },
  flow: { name: "", steps: [], description: "" },
  role: { name: "" },
  credential: { username: "", password: "", roleId: null, userIds: [], note: "" },
  scanRun: { tool: "", executedAt: "", endpointIds: [], command: "", note: "" },
  perspective: {
    title: "",
    category: "",
    target: "ENDPOINT",
    domainId: null,
    appliesToMethods: [],
    attributeIds: [],
    defaultTemplateId: null,
    sortOrder: 0,
    references: [],
    description: "",
    procedure: "",
    remediation: "",
  },
  attribute: { name: "" },
};
