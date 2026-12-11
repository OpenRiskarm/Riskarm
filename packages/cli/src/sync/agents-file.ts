import { FIELD_DESCRIPTIONS } from "./fields";
import { kinds } from "./kinds";

/** 同期先に置く、エージェント向けの説明のパス */
export const AGENTS_FILE_PATH = "AGENTS.md";

/** 種類ごとの項目の説明。編集できない項目には印を付ける */
function fieldReference(): string {
  return kinds
    .map((kind) => {
      const descriptions = FIELD_DESCRIPTIONS[kind.name] ?? {};
      const line = (field: string, suffix = "") =>
        `- \`${field}\`${suffix}: ${descriptions[field]}`;
      return [
        `### \`${kind.path.replace("{domainId}", "<ID>").replace("{id}", kind.key ? "<セル>" : "<ID>")}\``,
        "",
        ...[...kind.meta, ...Object.keys(kind.body)].map((field) => line(field)),
        ...kind.readOnly.map((field) => line(field, "（編集不可）")),
      ].join("\n");
    })
    .join("\n\n");
}

/**
 * 同期先に置く、エージェント向けの説明。取得のたびに同期先に書くので、CLI を更新すると内容も更新される
 */
export const AGENTS_FILE = `# Riskarm の同期先

このディレクトリは、Riskarm（脆弱性診断の管理ツール）のデータを \`riskarm\` コマンドで取得した git リポジトリです。
ファイルを編集して \`riskarm push\` で Riskarm に送信します。

## 守ること

- \`git commit\` しない。変更の送信は \`riskarm push\` で行う（コミットがあると pull と push が止まる）。
- ファイルの名前と、frontmatter の \`id\`、\`version\` を変えない。名前は ID で決まる。
- \`users.yaml\`、\`.riskarm/\`、この \`AGENTS.md\` を編集しない（送信されない。編集した行が Riskarm でも変わると、Riskarm の内容に置き換わる）。
- このリポジトリを外部に push しない。\`domains/<ID>/credentials/\` に診断用アカウントのパスワードが平文で入っている。

## コマンド

| コマンド | 動作 |
|---|---|
| \`riskarm pull\` | Riskarm の変更を取得して取り込む。編集中のファイルに Riskarm の変更が重なるときは、編集に重ねる（下の「push の結果」の「競合」） |
| \`riskarm status\` | 編集したファイルと、取り込んでいない Riskarm の変更を示す |
| \`riskarm diff [パス]\` | Riskarm の最新の内容と、編集した内容の差分を示す |
| \`riskarm new <種類> [--domain <ID>] [名前]\` | 新規のファイルを、主な項目を並べた内容で作る（送信はしない）。書ける項目は下の「項目」 |
| \`riskarm push [パス]\` | 編集した内容を送信する。結果をファイルごとに示す |
| \`riskarm push --delete <ファイル>\` | 削除したファイルを、Riskarm からも削除する |
| \`riskarm watch\` | 動き続けて、定期的に取得する（送信はしない） |
| \`riskarm api <メソッド> <パス>\` | Riskarm の API を呼び、応答を標準出力に出す（下の「ファイルから行えない操作」） |
| \`riskarm routes [<メソッド> <パス>]\` | API のルートの一覧、または 1 つのルートの入力の形を示す |
| \`riskarm upload image <ファイル>\`、\`riskarm upload scan-file <スキャン記録のID> <ファイル>\` | 画像、スキャン結果のファイルをアップロードする |

## ファイル

| パス | 内容 |
|---|---|
| \`domains/<ID>/domain.md\` | 診断対象のドメイン、報告書の設定 |
| \`domains/<ID>/findings/<ID>.md\` | Finding（指摘事項） |
| \`domains/<ID>/endpoints/<ID>.md\` | エンドポイント |
| \`domains/<ID>/flows/<ID>.md\` | 遷移フロー |
| \`domains/<ID>/test-items/<ID>.md\` | 診断項目（エンドポイントか遷移フロー × 診断観点） |
| \`domains/<ID>/roles/<ID>.md\` | 認可のロール |
| \`domains/<ID>/authz/<エンドポイントのID>-<ロールのID>-<OWN か OTHER>.md\` | 認可マトリクスのセル。未設定のセルもファイルがある |
| \`domains/<ID>/credentials/<ID>.md\` | 診断用アカウント |
| \`domains/<ID>/scan-runs/<ID>.md\` | スキャン記録 |
| \`templates/<ID>.md\` | Finding のテンプレート |
| \`perspectives/<ID>.md\` | 診断観点 |
| \`attributes/<ID>.md\` | 属性 |
| \`users.yaml\` | ユーザーの ID と名前（\`assignedUserId\` などの値） |

他のファイルへの参照は ID で書いてある（\`testItemIds\`、\`endpointId\`、\`attributeIds\` など）。添付画像は \`/api/attachments/...\` のリンクで、実体は取得しない。

## ファイルの形式

frontmatter（YAML）の後に、\`<!-- riskarm:項目名 -->\` の行で区切った本文が続く。

\`\`\`
---
id: 12
version: 3
title: 反射型クロスサイトスクリプティング
severity: 高
---
<!-- riskarm:description -->
検索結果の画面で、パラメータ q の値がそのまま出力される。
<!-- riskarm:reproductionSteps -->
手順 1
<!-- riskarm:reproductionSteps -->
手順 2
\`\`\`

- 区切りの行と frontmatter の項目の行を消さない。値を空にするときは、行を残して値だけを空にする。
- \`reproductionSteps\` は、手順ごとに区切りの行を繰り返す。
- 本文は Markdown。区切りの行から次の区切りの行までが、そのまま値になる。

## 作成と削除

- 作成: \`riskarm new finding --domain 10 new-xss\` のように実行すると、主な項目を並べたファイル（\`domains/10/findings/new-xss.md\`）ができる。値を書いて push すると、ファイルは ID の名前に変わる（結果に \`new-xss.md → 12.md\` と出る）。種類は finding、template、domain、endpoint、flow、role、credential、scanRun、perspective、attribute。\`--domain\` は、ドメインのディレクトリに置く種類（finding、endpoint、flow、role、credential、scanRun）に付ける。ドメイン固有の診断観点は \`--domain\` を付けずに作り、ファイルの \`domainId\` に書く。
- 手でファイルを作るときは、同じ種類のディレクトリに数字でない名前（\`new-xss.md\` など）で作る。\`id\`、\`version\` と、編集不可の項目は書かない。
- 新規のドメインは \`riskarm new domain <名前>\`（\`domains/<名前>/domain.md\`）。配下のファイルは、ドメインを作成した後の push で送信される。
- テンプレートから Finding を作るときは、\`templates/<ID>.md\` を \`domains/<ID>/findings/<数字でない名前>.md\` に写し、\`id\`、\`version\`、\`category\`、\`attributeIds\` の項目を削除してから編集する（\`attributeIds\` は、続く \`- 1\` のような値の行も削除する）。
- 新規の Finding には \`status\`、\`reviewerUserId\`、\`assignedUserId\` も書ける。作成の後に続けて送るので、そこで拒否されたとき（権限が無い、など）は Finding だけが作成され、結果に理由が出る。ID の名前に変わったファイルを直して送り直す。
- 認可のセルは作成しない。エンドポイントとロールの組ごとに、取得したファイル（\`domains/<ID>/authz/\`）があるので、それを編集する。エンドポイントやロールを作成した後は、push の後にセルのファイルが現れる。
- OTHER のセルのファイルは、エンドポイントのファイルの \`authzSplit\` を true にして push すると現れる。\`target: OTHER\` の発生箇所も、分けたエンドポイントにだけ書ける。
- ロールの並び順は、ロールのファイルの \`sortOrder\` を書き換えて push する。
- 診断項目はファイルから作成できない（下の「ファイルから行えない操作」）。
- 削除: ファイルを削除して、削除したファイルのパスを指定して \`riskarm push --delete domains/10/findings/100.md\`。ディレクトリの指定や指定なしでは削除しない。Finding、ドメイン、エンドポイントなどの削除は管理者の APIトークンが要る。
- ファイルを別の名前や場所に移さない。移したファイルが残っている間は、元のファイルの削除を送らない。

## 取得

\`riskarm watch\` をこの同期先で動かしている間は、既定では 5 分ごとに Finding、テンプレート、ドメインを取得し、それ以外の種類は 1 時間ごとに取得する。編集中のファイルに Riskarm の変更が重なるときは、どのファイルも更新しない（\`riskarm pull\` で編集に重ねる）。手元でロールの \`sortOrder\` を変えていて、同じドメインのロールの並び順が Riskarm で変わったときも、どのファイルも更新しない（\`riskarm pull\` で並び順を取り込み、\`sortOrder\` を確かめてから push する）。作業を始める前と、Finding を作成する前に \`riskarm pull\` を実行すると、他のユーザーの最新の作業が反映される。

## ファイルから行えない操作

次の操作はファイルから行えない。\`riskarm api\` と \`riskarm upload\` を使う。応答は標準出力に JSON で出るので、\`jq\` やスクリプトにそのまま渡せる。

| 操作 | コマンド |
|---|---|
| APIトークンの持ち主（自分）の ID を調べる（\`assignedUserId\`、\`reviewerUserId\`、\`assigneeUserId\` と比べる） | \`riskarm api GET /api/auth/check\` |
| 診断項目を作成する（エンドポイントか遷移フロー × 診断観点）。作成した項目は、取得されたファイルを編集する | \`riskarm api POST /api/domains/<ID>/test-items/expand --json '{"endpointIds":[1,2],"perspectiveIds":[3]}'\` |
| エンドポイントの担当者を、そのエンドポイントの診断項目の担当者にも設定する（\`assigneeUserId\` は null で担当を外す。\`version\` はエンドポイントのファイルの値） | \`riskarm api PUT /api/endpoints/<ID> --json '{"assigneeUserId":2,"applyAssigneeToTestItems":true,"version":3}'\` |
| エンドポイントを JSON からインポートする | \`riskarm api POST /api/domains/<ID>/endpoints/import --json @endpoints.json\` |
| 画像（PNG、JPEG、GIF、WebP、SVG、10MB まで）をアップロードして、本文に貼る Markdown を得る | \`riskarm upload image screenshot.png\` |
| 本文の画像を保存する | \`riskarm api GET /api/attachments/<キー> --output image.png\` |
| スキャン記録にファイル（90MB まで）を添付する | \`riskarm upload scan-file <スキャン記録のID> result.json\` |
| スキャン記録のファイルを保存する、削除する（ファイルの ID はスキャン記録のファイルの \`files\` にある）。削除は元に戻せず、添付した人、記録の作成者、管理者だけが行える | \`riskarm api GET /api/scan-runs/<ID>/files/<ファイルのID> --output result.json\`、\`riskarm api DELETE /api/scan-runs/<ID>/files/<ファイルのID>\` |
| 報告書の内容を取得する | \`riskarm api GET /api/reports/domains/<ID>\`、\`riskarm api GET /api/reports/findings/<ID>\` |
| 報告書の PDF を保存する（生成に数十秒かかることがある） | \`riskarm api GET /api/reports/domains/<ID>/pdf --output report.pdf\`、\`riskarm api GET /api/reports/findings/<ID>/pdf --output finding.pdf\` |

- GET 以外が成功すると、\`riskarm pull\` と同じ取得まで行う（取得の表示は標準エラー出力に出る）。取得しなかった理由や取得の失敗が出たときは、ファイルを編集する前に \`riskarm pull\` を実行する。
- ループなどで続けて何度も呼ぶときは \`--no-pull\` を付け、最後に \`riskarm pull\` を 1 回実行する。
- 入力の形は \`riskarm routes POST /api/domains/:domainId/test-items/expand\` のように調べる（param、query、json の JSON Schema が出る）。パスは \`riskarm routes\` の一覧に出る書き方（\`:domainId\` など）のまま指定する。画像とスキャン結果の送信は本文が JSON でないので、本文の形が出ない。この 2 つは \`riskarm upload\` で送る。
- 表に無い API も、\`riskarm routes\` の一覧から同じ方法で呼べる。一覧の API は \`--paginate\` を付けると、最後のページまで読んで 1 件を 1 行の JSON で出す。ファイルがある種類の編集は、Riskarm の変更を編集に重ねられるよう、ファイルと \`riskarm push\` で行う。
- バイナリの応答（PDF、画像、スキャン結果）は \`--output <パス>\` で保存する。既にあるファイルは \`--overwrite\` を付けたときだけ上書きする。
- 終了コードは、成功が 0、実行時の失敗が 1、引数の形式と設定の誤りが 2。失敗の理由は標準エラー出力に出る。
- 診断項目の作成: \`endpointIds\` と \`flowIds\` はどちらか一方だけを指定する。ID は \`domains/<ID>/endpoints/\`、\`domains/<ID>/flows/\`、\`perspectives/\` のファイルで調べる。\`perspectiveIds\` には、対象と同じ \`target\`（\`endpointIds\` なら ENDPOINT、\`flowIds\` なら FLOW）で、\`domainId\` が null かこのドメインの診断観点を指定する（それ以外は 400）。応答の \`created\` は、作成した項目ごとの配列 \`[診断項目のID, エンドポイントか遷移フローのID, 診断観点のID, progress, result, 担当者のID]\`。作らなかった組は \`skipped\` に返り、\`reason\` は exists（作成済み）、deleted（削除済みの項目がある。復元は管理者が行う）、method（エンドポイントのメソッドが診断観点の対象メソッドに含まれない。遷移フローには無い）のいずれか。
- エンドポイントのインポート: ファイルは \`{ "endpoints": [...] }\` の形にする。登録済みのもの（origin、method、path が同じ）はインポートしない。
- 読み取り専用の APIトークンでは、GET 以外は 403 になる。

## 項目

\`id\` と \`version\` はどの種類でも編集しない。Finding の本文と発生箇所などは、担当者か管理者の APIトークンだけが編集できる。

${fieldReference()}

## Finding の参照

Finding の本文では、同じドメインの別の Finding を \`[タイトル](finding:ID)\` と書いて参照できる。タイトルの Markdown や HTML の記号と丸括弧は \`\\\` でエスケープする。ドメインの報告書のプレビューと PDF では参照先の今のタイトルと番号（例: タイトル（指摘事項 3））になり、Finding 単体の報告書では \`[ ]\` の中の文字になる。報告書の内容を取得する API が返す本文は、書いた記法のまま。URL の直後に続けて書くと URL の一部になるので、空白を挟む。

## 履歴

Finding、テンプレート、ドメインは、Riskarm での変更 1 回が、変更したユーザーと日時の 1 コミットになっている。

\`\`\`sh
git log -p -- domains/10/findings/100.md   # 変更の履歴と差分
git blame domains/10/findings/100.md       # 行ごとの、最後に変更したユーザーと日時
git log --author=alice --since=2026-10-01  # ユーザーと期間を指定する
git diff riskarm                           # 送信していない変更
\`\`\`

それ以外の種類の変更は、取得ごとに「取得: 履歴を残さない変更」のコミットにまとまる。

## push の結果

| 表示 | 意味と対処 |
|---|---|
| 送信 | 送信した。ファイルは Riskarm が保存した内容に置き換わる。手元と Riskarm で別の項目を変えたファイルは、Riskarm の内容に手元で変えた項目を重ねてから送信する（先に「取り込み」を表示する） |
| 競合 | 送信していない。次のどれかに当たる: 手元と Riskarm で同じ項目を別の値に変えた、項目として読めない（理由を表示する）、ロールの \`sortOrder\` を変えたが同じドメインのロールの並び順が Riskarm で変わった、どちらかで削除した。同じ項目を変えたファイルと読めないファイルは、Riskarm の変更を編集に行ごとに重ねる。Riskarm で削除されたファイルは、編集をファイルに残して案内を表示する。手元で削除したファイルが Riskarm で変更されていたときは、ファイルを戻す（削除するときは再び削除して \`riskarm push --delete\`）。表示された項目を確かめ、競合の印（\`<<<<<<<\` から \`>>>>>>>\` まで）があれば解消してから push し直す |
| 検証エラー | 値や形式が正しくない。表示された項目を直す |
| 失敗 | Riskarm が拒否した（権限が無い、送信の直前に他のユーザーが保存した、など）。表示された理由を確認する。保存と重なったときは \`riskarm pull\` で取り込んでから push し直す |
| 変更なし | 書式だけが違った。取得したときの書式に戻した |
| 対象外 | 同期の対象ではないファイル、または \`--delete\` とパスを指定していない削除 |
`;
