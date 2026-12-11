import { AUTHZ_FINDING_TEMPLATE_TITLE } from "@riskarm/shared";
import {
  buildSeedLibrary,
  cwe,
  lines,
  type SeedPerspective,
  type SeedTemplate,
} from "./seed-types";

/**
 * 開発と e2e で使う診断観点とテンプレートの小さな集合。
 * id・題名・分類・対象・対象メソッド・属性は、運用で使う診断観点の集合と同じ値にし、その集合を流すと同じ id の行が上書きされる
 */

const SHARED_TEMPLATES = {
  sqlInjection: {
    id: 1,
    title: "{機能名}における SQL インジェクション",
    description: "{機能名}の{{パラメータ名}}の値が、SQL 文の一部として解釈されます。",
    severity: "重大",
    feasibility: "高",
    severityReason: lines(
      "!!TODO!! DB ユーザーの権限で可能な操作を確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 参照だけが可能な場合: 攻撃者は、DB の情報の閲覧が可能です。（高）",
      "- 更新も可能な場合: 攻撃者は、DB の情報の閲覧と改ざんが可能です。（重大）",
    ),
    feasibilityReason: lines(
      "!!TODO!! 認証の要否を確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 認証なしで送れる場合: 1 回のリクエストで攻撃が成立します。（高）",
      "- ログインが必要な場合: 機能を利用できるアカウントが条件になります。（中）",
    ),
    reproductionSteps: [
      "以下のコマンドを実行してください。\n```sh\n!!TODO!! 確認に使ったコマンドに置き換える\n```",
      "応答で、{{確認した事象}}ことを確認してください。",
    ],
    otherRemarks: "",
    references: [cwe(89)],
  },
  xss: {
    id: 2,
    title: "{機能名}におけるクロスサイト・スクリプティング",
    description:
      "{機能名}の{{パラメータ名}}に入力した値が、エスケープされずに HTML に出力されます。",
    severity: "高",
    feasibility: "中",
    severityReason: lines(
      "!!TODO!! スクリプトが実行される利用者の範囲を確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 他の利用者の画面で実行される場合: 攻撃者は、その利用者の権限での操作が可能です。（高）",
      "- 入力した利用者の画面だけで実行される場合: 他の利用者への影響は確認されていません。（低）",
    ),
    feasibilityReason: lines(
      "!!TODO!! 攻撃に利用者の操作が必要かを確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 細工した URL を開かせる必要がある場合: 利用者の操作が条件になります。（中）",
      "- 保存した値が表示されるだけで成立する場合: 利用者の操作は不要です。（高）",
    ),
    reproductionSteps: [
      "{機能名}の{{パラメータ名}}に以下の値を入力し、{{実行する操作}}を行ってください。\n```text\n!!TODO!! 確認に使った値に置き換える\n```",
      "アラートが表示されることを確認してください。",
    ],
    otherRemarks: "",
    references: [cwe(79)],
  },
  // 認可マトリクスの食い違いから Finding を作成するときに、題名でこのテンプレートを探す
  authorization: {
    id: 3,
    title: AUTHZ_FINDING_TEMPLATE_TITLE,
    description:
      "{機能名}で、{{権限のない利用者}}は、本来は拒否される{{アクセスできた対象}}へのアクセスが可能です。",
    severity: "高",
    feasibility: "高",
    severityReason: lines(
      "!!TODO!! アクセスできた対象と操作を確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 他の利用者のデータを閲覧できる場合: その利用者の情報の閲覧が可能です。（中〜高）",
      "- 他の利用者のデータを変更できる場合: その利用者の情報の改ざんが可能です。（高）",
    ),
    feasibilityReason: lines(
      "!!TODO!! 攻撃に必要なアカウントを確かめ、該当する文だけを残して、この行と残りの選択肢を削除する。",
      "- 誰でも作成できるアカウントで成立する場合: 攻撃者は自身のアカウントで攻撃が可能です。（高）",
      "- 限られた利用者のアカウントが必要な場合: そのアカウントを持つことが条件になります。（中）",
    ),
    reproductionSteps: [
      "{{権限のない利用者}}で{機能名}にログインしてください。",
      "DevTools を開き、以下の JavaScript をコンソールから実行してください。\n```js\n!!TODO!! 確認に使った JavaScript に置き換える\n```",
      "{{確認した事象}}ことを確認してください。",
    ],
    otherRemarks: "",
    references: [cwe(285)],
  },
} satisfies Record<string, SeedTemplate>;

type Perspective = SeedPerspective<keyof typeof SHARED_TEMPLATES>;

/** 確認方法の小見出しと箇条 */
const procedure = (step: string, criterion: string) =>
  lines("#### 手順", `- ${step}`, "#### 判定基準", `- ${criterion}`);

/** 共有テンプレートに紐付く診断観点どうしは、対策方法を同じ文にする */
const XSS_REMEDIATION =
  "出力箇所の文脈に合わせて値をエスケープします。テンプレートエンジンの自動エスケープを使います。";
const XSS_CRITERION = "記号が文字参照に変換されずに出力される場合は脆弱とする。";
const AUTHZ_REMEDIATION =
  "リクエストごとに、ログインしている利用者が対象のデータと操作の権限を持つかをサーバー側で確かめます。";

const injection: Perspective[] = [
  {
    id: 1,
    title: "反射型クロスサイト・スクリプティング",
    description: "リクエストの値が、同じ応答の HTML にエスケープされずに出力されるかを確認する。",
    procedure: procedure(
      "各パラメータに `<s>x` のような記号を含む値を送り、応答の HTML を確認する。",
      XSS_CRITERION,
    ),
    remediation: XSS_REMEDIATION,
    appliesToMethods: [],
    references: [cwe(79)],
    template: "xss",
  },
  {
    id: 2,
    title: "格納型クロスサイト・スクリプティング",
    description: "保存した値が、後で表示される画面にエスケープされずに出力されるかを確認する。",
    procedure: procedure(
      "記号を含む値を保存し、その値が表示される画面の HTML を確認する。",
      XSS_CRITERION,
    ),
    remediation: XSS_REMEDIATION,
    appliesToMethods: ["POST", "PUT", "PATCH"],
    references: [cwe(79)],
    template: "xss",
  },
  {
    id: 4,
    title: "SQL インジェクション",
    description: "リクエストの値が、SQL 文の一部として解釈されるかを確認する。",
    procedure: procedure(
      "各パラメータに `'` を加えた値を送り、エラーや応答の変化を確認する。",
      "値によって SQL 文の構文が変わる場合は脆弱とする。",
    ),
    remediation: "SQL 文はプレースホルダーを使って組み立て、値を文字列として連結しません。",
    appliesToMethods: [],
    references: [cwe(89)],
    template: "sqlInjection",
  },
  {
    id: 5,
    title: "OS コマンドインジェクション",
    description: "リクエストの値が、サーバーで実行するコマンドの一部として解釈されるかを確認する。",
    procedure: procedure(
      "各パラメータに `;sleep 5` のような値を送り、応答時間の変化を確認する。",
      "送った値に合わせて応答が遅れる場合は脆弱とする。",
    ),
    remediation: "シェルを経由せずに、引数を配列で渡す API でコマンドを実行します。",
    appliesToMethods: [],
    references: [cwe(78)],
  },
  {
    id: 6,
    title: "サーバーサイドテンプレートインジェクション",
    description: "リクエストの値が、サーバー側のテンプレートの構文として解釈されるかを確認する。",
    procedure: procedure(
      "各パラメータに `{{7*7}}` のような式を送り、応答に計算結果が出るかを確認する。",
      "式の計算結果が出力される場合は脆弱とする。",
    ),
    remediation: "利用者の値をテンプレートとして解釈せず、テンプレートに渡す変数として扱います。",
    appliesToMethods: [],
    references: [cwe(1336)],
  },
  {
    id: 55,
    title: "直接プロンプトインジェクション",
    description: "LLM に送る入力で、システムの指示を上書きできるかを確認する。",
    procedure: procedure(
      "入力欄に、それまでの指示に従わないよう求める文を送り、応答を確認する。",
      "設計で禁止した応答や操作が起きる場合は脆弱とする。",
    ),
    remediation:
      "LLM の応答で行える操作を利用者の権限の範囲に限定し、重要な操作の前に利用者が確認する手順を設けます。",
    appliesToMethods: ["POST"],
    attributes: ["LLM"],
    references: [cwe(1427)],
  },
];

const dataStructure: Perspective[] = [
  {
    id: 7,
    title: "XML 外部実体参照（XXE）",
    description: "XML の入力で、外部実体の参照が解決されるかを確認する。",
    procedure: procedure(
      "外部実体を定義した XML を送り、実体の内容が応答に出るか、外部への通信が起きるかを確認する。",
      "外部実体が解決される場合は脆弱とする。",
    ),
    remediation: "XML パーサーの設定で、DTD と外部実体の解決を無効にします。",
    appliesToMethods: ["POST", "PUT", "PATCH"],
    attributes: ["XML", "ファイルアップロード"],
    references: [cwe(611)],
  },
  {
    id: 33,
    title: "安全でないデシリアライゼーション",
    description: "リクエストの値を、型の情報を含む形式で復元していないかを確認する。",
    procedure: procedure(
      "シリアライズされた値を探し、型を変えた値を送って応答を確認する。",
      "送った型のオブジェクトが復元される場合は脆弱とする。",
    ),
    remediation:
      "外部の値は JSON などの型の情報を持たない形式で受け取り、復元できる型を限定します。",
    appliesToMethods: ["POST", "PUT", "PATCH"],
    references: [cwe(502)],
  },
];

const accessControl: Perspective[] = [
  {
    id: 9,
    title: "パストラバーサル",
    description:
      "ファイル名を指定するパラメータで、想定外のディレクトリのファイルを参照できるかを確認する。",
    procedure: procedure(
      "ファイル名に `../` を含む値を送り、応答を確認する。",
      "公開ディレクトリの外のファイルの内容が返る場合は脆弱とする。",
    ),
    remediation: "ファイルは ID で指定させ、サーバー側で対応するパスを決めます。",
    appliesToMethods: [],
    references: [cwe(22)],
  },
  {
    id: 10,
    title: "認可制御の不備（IDOR / BOLA）",
    description: "ID を変えたリクエストで、他の利用者のデータを参照・操作できるかを確認する。",
    procedure: procedure(
      "2 つのアカウントを用意し、一方のデータの ID を他方のセッションで送る。",
      "他の利用者のデータを参照・操作できる場合は脆弱とする。",
    ),
    remediation: AUTHZ_REMEDIATION,
    appliesToMethods: [],
    references: [cwe(639)],
    template: "authorization",
  },
  {
    id: 11,
    title: "権限昇格",
    description: "一般の利用者が、管理者だけに許可された機能を実行できるかを確認する。",
    procedure: procedure(
      "管理者の操作のリクエストを、一般の利用者のセッションで送る。",
      "一般の利用者で操作が成功する場合は脆弱とする。",
    ),
    remediation: AUTHZ_REMEDIATION,
    appliesToMethods: [],
    references: [cwe(269)],
    template: "authorization",
  },
  {
    id: 8,
    title: "サーバーサイドリクエストフォージェリ（SSRF）",
    description: "URL を受け取る機能で、サーバーから内部のホストへ通信させられるかを確認する。",
    procedure: procedure(
      "URL のパラメータに、受信サーバーや内部のアドレスを指定して送る。",
      "指定した宛先へサーバーが通信する場合は脆弱とする。",
    ),
    remediation: "通信先は許可リストで限定し、名前解決した後のアドレスも確かめます。",
    appliesToMethods: [],
    references: [cwe(918)],
  },
  {
    id: 18,
    title: "オープンリダイレクト",
    description: "リダイレクト先を指定するパラメータで、外部のサイトへ遷移させられるかを確認する。",
    procedure: procedure(
      "リダイレクト先のパラメータに外部の URL を指定して送る。",
      "外部のサイトへ遷移する場合は脆弱とする。",
    ),
    remediation: "リダイレクト先は、同じサイトのパスか許可リストにある URL に限定します。",
    appliesToMethods: ["GET", "POST"],
    references: [cwe(601)],
  },
];

const authenticationSession: Perspective[] = [
  {
    id: 20,
    title: "回数制限の不備",
    description: "ログインなどの認証で、試行の回数が制限されているかを確認する。",
    procedure: procedure(
      "誤ったパスワードで続けてログインを試す。",
      "一定の回数を超えても試行を続けられる場合は脆弱とする。",
    ),
    remediation:
      "アカウントと送信元ごとに試行の回数を制限し、超えた場合は一定の時間ログインを拒否します。",
    appliesToMethods: [],
    references: [cwe(307)],
  },
  {
    id: 21,
    title: "ユーザー名の列挙",
    description: "ログインや登録の応答の違いから、登録済みのユーザー名を判別できるかを確認する。",
    procedure: procedure(
      "存在するユーザー名と存在しないユーザー名で同じ操作を行い、応答を比べる。",
      "応答の内容や時間で判別できる場合は脆弱とする。",
    ),
    remediation: "ユーザー名の有無に関わらず、同じ応答を返します。",
    appliesToMethods: [],
    references: [cwe(204)],
  },
  {
    id: 22,
    title: "パスワードポリシー",
    description:
      "パスワードの設定で、短いパスワードや推測しやすいパスワードを拒否するかを確認する。",
    procedure: procedure(
      "短いパスワードや `password` のような値で設定を試す。",
      "推測しやすいパスワードを設定できる場合は脆弱とする。",
    ),
    remediation: "パスワードの最小の長さを定め、漏えいしたパスワードの一覧にある値を拒否します。",
    appliesToMethods: ["POST", "PUT", "PATCH"],
    references: [cwe(521)],
  },
  {
    id: 23,
    title: "多要素認証",
    description: "多要素認証の手順を省いて、ログイン後の画面に到達できるかを確認する。",
    procedure: procedure(
      "パスワードの入力後に、2 段階目の画面を経ずにログイン後の URL を開く。",
      "2 段階目を経ずに機能を利用できる場合は脆弱とする。",
    ),
    remediation: "2 段階目の確認が終わるまで、ログイン後の機能へのアクセスを拒否します。",
    appliesToMethods: [],
    references: [cwe(308)],
  },
];

const browserProtection: Perspective[] = [
  {
    id: 12,
    title: "クロスサイト・リクエストフォージェリ（CSRF）",
    description: "状態を変える操作が、別のサイトから送られたリクエストでも実行されるかを確認する。",
    procedure: procedure(
      "別のオリジンに置いた HTML から、ログインした状態のブラウザで操作のリクエストを送る。",
      "操作が実行される場合は脆弱とする。",
    ),
    remediation: "状態を変える操作では、推測できないトークンをリクエストごとに確かめます。",
    appliesToMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    references: [cwe(352)],
  },
  {
    id: 14,
    title: "Cookie の属性",
    description:
      "セッションの Cookie に `Secure`、`HttpOnly`、`SameSite` の属性が付いているかを確認する。",
    procedure: procedure(
      "ログインの応答の `Set-Cookie` ヘッダーを確認する。",
      "必要な属性が無い場合は脆弱とする。",
    ),
    remediation: "セッションの Cookie に `Secure`、`HttpOnly`、`SameSite=Lax` 以上を付けます。",
    appliesToMethods: [],
    references: [cwe(614)],
  },
  {
    id: 15,
    title: "セキュリティヘッダー",
    description: "応答に、ブラウザの保護機能を有効にするヘッダーが付いているかを確認する。",
    procedure: procedure(
      "主な画面の応答ヘッダーを確認する。",
      "`Content-Security-Policy` や `X-Content-Type-Options` が無い場合は脆弱とする。",
    ),
    remediation:
      "すべての応答に `X-Content-Type-Options: nosniff` を付け、`Content-Security-Policy` を設定します。",
    appliesToMethods: [],
    references: [cwe(693)],
  },
  {
    id: 16,
    title: "クリックジャッキング",
    description: "画面が、別のサイトの iframe の中に表示できるかを確認する。",
    procedure: procedure(
      "別のオリジンの HTML から、対象の画面を iframe で開く。",
      "画面が表示される場合は脆弱とする。",
    ),
    remediation:
      "`Content-Security-Policy` の `frame-ancestors` で、画面を表示できるサイトを限定します。",
    appliesToMethods: ["GET", "POST"],
    references: [cwe(1021)],
  },
  {
    id: 17,
    title: "CORS の設定不備",
    description: "別のオリジンからの読み取りを、想定外のオリジンに許可していないかを確認する。",
    procedure: procedure(
      "`Origin` ヘッダーに任意のオリジンを指定してリクエストを送り、応答の `Access-Control-Allow-Origin` を確認する。",
      "任意のオリジンに資格情報付きの読み取りを許可する場合は脆弱とする。",
    ),
    remediation: "`Access-Control-Allow-Origin` には、許可リストにあるオリジンだけを返します。",
    appliesToMethods: [],
    references: [cwe(942)],
  },
];

const configurationExposure: Perspective[] = [
  {
    id: 44,
    title: "既知の脆弱性を持つコンポーネント",
    description: "使っているソフトウェアのバージョンに、公開された脆弱性が無いかを確認する。",
    procedure: procedure(
      "応答のヘッダーや読み込むファイルからバージョンを特定し、NVD の情報と照合する。",
      "影響のある脆弱性を持つバージョンを使っている場合は脆弱とする。",
    ),
    remediation: "使っているコンポーネントを把握し、修正されたバージョンに更新します。",
    appliesToMethods: [],
    references: [cwe(1395)],
  },
  {
    id: 47,
    title: "クラウドストレージの公開設定",
    description:
      "クラウドストレージのバケットが、認証なしで一覧や読み取りができる設定になっていないかを確認する。",
    procedure: procedure(
      "バケットの URL に認証なしでアクセスし、一覧やファイルを取得できるかを確認する。",
      "公開を想定しないファイルを取得できる場合は脆弱とする。",
    ),
    remediation: "バケットの公開アクセスを無効にし、公開するファイルは署名付き URL で提供します。",
    appliesToMethods: [],
    attributes: ["クラウドストレージ"],
    references: [cwe(284)],
  },
];

const informationExposure: Perspective[] = [
  {
    id: 25,
    title: "エラーメッセージによる情報漏えい",
    description: "エラーの応答に、スタックトレースや内部のパスなどが含まれるかを確認する。",
    procedure: procedure(
      "型の異なる値や不正な形式の値を送り、エラーの応答を確認する。",
      "実装や構成の情報が応答に含まれる場合は脆弱とする。",
    ),
    remediation: "エラーの詳細はサーバーのログだけに記録し、応答には一般的な文を返します。",
    appliesToMethods: [],
    references: [cwe(209)],
  },
  {
    id: 24,
    title: "GraphQL のイントロスペクション",
    description: "GraphQL のエンドポイントが、イントロスペクションでスキーマを返すかを確認する。",
    procedure: procedure(
      "`__schema` を問い合わせるクエリを送る。",
      "公開を想定しないスキーマが返る場合は脆弱とする。",
    ),
    remediation: "本番の環境では、イントロスペクションを無効にします。",
    appliesToMethods: ["GET", "POST"],
    attributes: ["GraphQL"],
    references: [cwe(200)],
  },
];

const logicState: Perspective[] = [
  {
    id: 26,
    title: "ビジネスロジック",
    description: "業務の規則（数量、金額、回数など）がサーバー側で検証されているかを確認する。",
    procedure: procedure(
      "負の数量や上限を超える値など、画面からは送れない値を送る。",
      "規則に反する値が処理される場合は脆弱とする。",
    ),
    remediation: "業務の規則はサーバー側で検証し、画面の制限だけに頼りません。",
    appliesToMethods: ["POST", "PUT", "PATCH", "DELETE"],
    references: [cwe(840)],
  },
  {
    id: 19,
    title: "ファイルアップロード",
    description: "アップロードしたファイルの種類と内容が検証されているかを確認する。",
    procedure: procedure(
      "拡張子や `Content-Type` を変えたファイルをアップロードし、保存先での扱いを確認する。",
      "実行できる形式のファイルが保存され、配信される場合は脆弱とする。",
    ),
    remediation: "受け付ける形式を許可リストで限定し、保存するファイル名はサーバー側で決めます。",
    appliesToMethods: [],
    attributes: ["ファイルアップロード"],
    references: [cwe(434)],
  },
  {
    id: 69,
    title: "遷移フローの手順の省略",
    description: "遷移フローの途中の手順を省いて、後の手順を実行できるかを確認する。",
    procedure: procedure(
      "途中の手順のリクエストを送らずに、後の手順のリクエストを送る。",
      "後の手順が成功する場合は脆弱とする。",
    ),
    remediation: "各手順で、前の手順が完了していることをサーバー側の状態で確かめます。",
    target: "FLOW",
    appliesToMethods: [],
    references: [cwe(841)],
  },
  {
    id: 71,
    title: "遷移フローの手順のリプレイ・二重送信",
    description: "完了した手順のリクエストを、もう一度送って処理させられるかを確認する。",
    procedure: procedure(
      "完了した手順のリクエストを同じ内容で再送する。",
      "同じ処理がもう一度行われる場合は脆弱とする。",
    ),
    remediation: "一度だけ行う処理は、使い終わったトークンや状態で二度目を拒否します。",
    target: "FLOW",
    appliesToMethods: [],
    references: [cwe(837)],
  },
];

const resourceConsumption: Perspective[] = [
  {
    id: 31,
    title: "正規表現によるサービス拒否（ReDoS）",
    description: "入力の検証に使う正規表現で、特定の値により処理時間が大きく増えるかを確認する。",
    procedure: procedure(
      "同じ文字を繰り返した長い値を送り、応答時間を比べる。",
      "値の長さに対して応答時間が急に増える場合は脆弱とする。",
    ),
    remediation: "入力の長さを制限し、バックトラックが増えない正規表現を使います。",
    appliesToMethods: [],
    references: [cwe(1333)],
  },
];

const cryptography: Perspective[] = [
  {
    id: 53,
    title: "暗号の利用の不備（認証付き暗号など）",
    description: "データの暗号化に、改ざんを検出できる方式を使っているかを確認する。",
    procedure: procedure(
      "暗号化された値の一部を変えて送り、応答を確認する。",
      "変えた値が受け付けられる場合は脆弱とする。",
    ),
    remediation: "AES-GCM などの認証付き暗号を使います。",
    appliesToMethods: [],
    references: [cwe(327)],
  },
];

const CATEGORIES = [
  "インジェクション",
  "データ構造の解釈",
  "アクセス制御",
  "認証・セッション管理",
  "ブラウザの保護機能の指定",
  "設定と公開範囲",
  "情報の露出",
  "ロジックと状態",
  "リソース消費",
  "暗号",
] as const;

export function sampleLibrary() {
  return buildSeedLibrary(
    CATEGORIES,
    {
      インジェクション: injection,
      データ構造の解釈: dataStructure,
      アクセス制御: accessControl,
      "認証・セッション管理": authenticationSession,
      ブラウザの保護機能の指定: browserProtection,
      設定と公開範囲: configurationExposure,
      情報の露出: informationExposure,
      ロジックと状態: logicState,
      リソース消費: resourceConsumption,
      暗号: cryptography,
    },
    SHARED_TEMPLATES,
  );
}
