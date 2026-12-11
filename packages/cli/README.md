# Riskarm CLI（riskarm）

Claude Code などのエージェントや、シェルのスクリプトから Riskarm を操作するためのコマンドです。手元の PC で動かし、Riskarm の API に個人用の APIトークンで接続します。

- 検索、作成、編集、進捗の変更は同期で行います。Riskarm の全データを手元の git リポジトリに取得し、ファイルを編集して送信します（下の「同期」）。
- ファイルから行えない操作（診断項目の作成、エンドポイントのインポート、画像とスキャン結果のファイル、報告書の内容と PDF）と、スクリプトからの直接の呼び出しは、`riskarm api`、`riskarm routes`、`riskarm upload` で行います（下の「API の直接の呼び出し」）。

エージェントには、シェルとファイルを操作できるクライアントを使い、同期先のディレクトリで作業させてください。

## 準備

git（2.29 以上）、Node.js 22 以上、pnpm が必要です。

```sh
git clone https://github.com/OpenRiskarm/Riskarm.git
cd Riskarm
pnpm install
pnpm --filter @riskarm/cli build   # packages/cli/dist/cli.mjs ができます
mkdir -p ~/.local/bin
ln -sf "$PWD/packages/cli/dist/cli.mjs" ~/.local/bin/riskarm
command -v riskarm                 # ~/.local/bin/riskarm と出れば使えます
```

`~/.local/bin` が環境変数 `PATH` に入っている必要があります。`command -v riskarm` で何も出ないときは、シェルの設定ファイル（`~/.profile` など）に `export PATH="$HOME/.local/bin:$PATH"` を書き、シェルを開き直してください。エージェントが使う非対話のシェルからも `riskarm` を呼べます。

リポジトリを更新したときは、もう一度ビルドしてください（リンクは作り直さなくても新しいビルドを指します）。

Riskarm の画面のメニューから「APIトークン」を開き、トークンを作成します。作成した画面に表示されるトークンと接続先URLを、次の環境変数か、実行したディレクトリ（同期先の中では同期先の最上位）の `.env` に設定します。環境変数の値が `.env` より優先されます。

| 環境変数 | 内容 |
|---|---|
| `RISKARM_URL` | 接続先URL（必須） |
| `RISKARM_TOKEN` | APIトークン（必須） |

トークンを作成するときに、次の 2 つを選べます。

- 読み取り専用にする: このトークンでは GET 以外の API を使えません（403）。取得（`riskarm pull`）、報告書の取得、PDF の保存はできます。診断用アカウントのパスワードを含むすべてのデータを読めます。エージェントに書き込ませたくないときに使います。
- 管理者の権限を付ける（管理者だけ）: 担当していない Finding の編集や削除などの管理者用の API を使えます。選ばずに作成したトークンは、管理者のものでも管理者用の API を使えません。

ユーザーの管理、設定、トークンの管理、パスワードの変更は、どのトークンでも行えません。

書き込みを確実に止めるには、読み取り専用のトークンを使います。エージェントのクライアントの設定でシェルのコマンドを拒否する方法（`riskarm api DELETE` で始まるコマンドの拒否など）は、メソッドを小文字で書く、オプションを前に置くなどの書き方で外れるので、補助として使ってください。

エージェントのサンドボックスが同期先の `.git` への書き込みやネットワークを止める設定では、`riskarm` は失敗します。

## 同期

```sh
mkdir riskarm-data && cd riskarm-data
printf 'RISKARM_URL=https://riskarm.example.com\nRISKARM_TOKEN=rk_...\n' > .env
riskarm pull
```

エージェントは grep や sed などのシェルのツールで複数の Finding をまとめて確認・修正でき、`git log` や `git blame` で変更の履歴を調べられます。

| コマンド | 動作 |
|---|---|
| `riskarm pull` | Riskarm の変更を取得して取り込みます。空のディレクトリでは同期先を作ります |
| `riskarm watch` | 動き続けて、定期的に取得します。Finding、テンプレート、ドメインは `--interval` 秒ごと（既定 300）、それ以外の種類は `--full-interval` 秒ごと（既定 3600）に取得します。送信はしません |
| `riskarm status` | 編集したファイルと、取り込んでいない Riskarm の変更を示します |
| `riskarm diff [パス]` | Riskarm の最新の内容と、編集した内容の差分を示します |
| `riskarm new <種類> [--domain <ID>] [名前]` | 新規のファイルを、主な項目を並べた内容で作ります（例: `riskarm new finding --domain 10 new-xss`）。送信はしません |
| `riskarm push [パス]` | 編集した内容を送信します。削除したファイルを Riskarm からも削除するには、`riskarm push --delete <削除したファイル>` のようにファイルを指定します |

同期先のファイルの形式、項目の意味と値、作成と削除の方法、ファイルから行えない操作、履歴の調べ方は、同期先に作られる `AGENTS.md` に書いてあります。

- Finding、テンプレート、ドメインは、Riskarm での変更 1 回が、変更したユーザーと日時の 1 コミットになります。それ以外の種類（エンドポイント、遷移フロー、診断項目、認可、診断用アカウント、スキャン記録、診断観点、属性）は、取得ごとに変更を 1 コミットにまとめます。
- Riskarm でも変更されたファイルを編集していると、`riskarm pull` と `riskarm push` は Riskarm の内容に手元で変えた項目を重ね、Riskarm で変わった項目を表示します。手元と Riskarm で別の項目を変えたときは、そのファイルが送信するパスに含まれていれば、push は重ねた内容を送信します。
- 次のファイルは、push は送信せずに「競合」と表示します。内容を確かめてからもう一度 push します。
  - 手元と Riskarm で同じ項目を別の値に変えたファイルと、項目として読めないファイル（読めない理由を表示します）。Riskarm の変更を行ごとに重ね、両方で変えた行には競合の印（`<<<<<<<`）を残します。
  - 手元でロールの `sortOrder` を変えていて、同じドメインのロールの並び順が Riskarm で変わったファイル。
  - どちらかで削除したファイル。Riskarm で削除されたファイルは、編集をファイルに残します。手元で削除したファイルが Riskarm で変更されていたときは、ファイルを戻します（削除するときは、再び削除して `riskarm push --delete` を実行します）。
- 送信しないファイル（`users.yaml`、`AGENTS.md`、`.riskarm/` の下）を編集していて Riskarm でも変わったときは、手元と Riskarm で同じ行を変えていなければ Riskarm の変更を行ごとに重ねます。手元と Riskarm で同じ行を変えていれば Riskarm の内容にして、手元の内容を `refs/riskarm/kept` に残し、`git show` で確かめる方法を表示します。`AGENTS.md` は、CLI を更新したときにも内容が変わります。
- `riskarm watch` は、編集中のファイルに Riskarm の変更が重なるときと、手元でロールの `sortOrder` を変えていて同じドメインのロールの並び順が Riskarm で変わったときは、どのファイルも更新せずに対象のファイルを表示します。`riskarm pull` を実行すると取り込みます。同じ状態が続く間は、同じ表示を繰り返しません。
- 送信できる内容は、APIトークンのユーザーの権限で決まります。担当していない Finding の編集と、Finding やドメインなどの削除には、管理者の権限を付けた APIトークンが必要です。
- 認可マトリクスのセルは、未設定のものもファイルになります。ファイルの数は、ドメインごとにエンドポイントの数 × ロールの数（OWN と OTHER に分けたエンドポイントは 2 倍）です。
- 添付画像とスキャン結果のファイルの実体、設定、ユーザーの管理は同期しません。
- 取得は、Finding、テンプレート、ドメインの変更を変更の履歴から読みます。それ以外の種類は、前の取得から変更があった種類だけを全件読み直します。診断項目は、変更があったドメインの分だけを読み直します。変更が無ければ、D1 の読み取りは種類の数とドメインの数ほどの行です。

同期先には診断用アカウントのパスワードが平文で入ります。同期先のリポジトリを外部に push しないでください。同期先の内容は、エージェント（LLM）に渡ります。

## API の直接の呼び出し

どのディレクトリでも実行できます。応答は標準出力に出て、それ以外の表示（取得の表示、エラー）は標準エラー出力に出るので、`jq` やスクリプトにそのまま渡せます。

```sh
riskarm routes                                            # ルートの一覧（メソッドとパス）
riskarm routes POST /api/domains/:domainId/findings       # 入力の形（param、query、json の JSON Schema）
riskarm api GET /api/auth/check                           # APIトークンの持ち主
riskarm api GET /api/domains/10/endpoints --paginate      # 一覧を最後のページまで、1 件を 1 行の JSON で
riskarm api POST /api/domains/10/endpoints/import --json @endpoints.json
echo '{"endpointIds":[1,2],"perspectiveIds":[3]}' | riskarm api POST /api/domains/10/test-items/expand --json -
riskarm api GET /api/reports/domains/10/pdf --output report.pdf
riskarm upload image screenshot.png                       # 本文に貼る Markdown を出す
riskarm upload scan-file 5 result.json                    # スキャン記録 5 にファイルを添付する
```

| コマンド | 動作 |
|---|---|
| `riskarm api <メソッド> <パス>` | API を呼び、応答を出します。メソッドは GET、POST、PUT、PATCH、DELETE、パスは `/api/` から書き、クエリもパスに書きます |
| `--json <値>` | 本文の JSON。`-` は標準入力、`@<パス>` はファイルから読みます |
| `-o`, `--output <パス>` | GET の応答をファイルに保存します。PDF、画像、スキャン結果などのバイナリの応答では必須です。既にあるファイルは `--overwrite` を付けたときだけ上書きします。相対パスは、実行したディレクトリを基準にします |
| `--paginate` | 一覧の API（応答が `items` と `total` を持つもの）を最後のページまで読みます |
| `--no-pull` | 下の「書き込みの後の取得」を行いません |
| `riskarm routes [<メソッド> <パス>]` | ルートの一覧、または 1 つのルートの入力の形を出します。パスは一覧に出る書き方（`:domainId` など）のまま指定します |
| `riskarm upload image <ファイル> [--alt <文>]` | 画像（PNG、JPEG、GIF、WebP、SVG、10MB まで）をアップロードします |
| `riskarm upload scan-file <スキャン記録のID> <ファイル> [--name <名前>]` | スキャン結果のファイル（90MB まで）を添付します |

- 終了コードは、成功が 0、実行時の失敗（API のエラー、通信、ファイル）が 1、引数の形式と設定の誤りが 2 です。
- 書き込みの後の取得: 同期先の中で実行すると、GET 以外の `riskarm api` と `riskarm upload scan-file` が成功した後に、`riskarm pull` と同じ取得まで行います。同期先の `.env` に `RISKARM_URL` があり、今の接続先と違うときは取得しません。ループで続けて呼ぶときは `--no-pull` を付け、最後に `riskarm pull` を 1 回実行してください（取得のたびに D1 の読み取りと git の処理が発生します）。
- ファイルがある種類（Finding、エンドポイントなど）の編集は、同期で行ってください。`riskarm push` は、他のユーザーの変更を編集に重ねます。`riskarm api` で直接送ると、この処理は行われません。本文の `version` が必須の種類（Finding、エンドポイント、遷移フロー、スキャン記録、報告書の設定）は、`version` が古いと 409 で拒否されます。`version` を省略できる種類は、省略すると他のユーザーの変更を上書きします。
- `riskarm routes` は、サーバーが検証する入力（param、query、json）だけを示します。画像とスキャン結果の送信は本文が JSON でないので、本文の形が出ません。この 2 つは `riskarm upload` で送ります。
- 報告書の PDF は、生成に数十秒かかることがあります。
- エンドポイントのインポートは、正規化済みの JSON（`{ "endpoints": [...] }`）だけを受け付けます。OpenAPI や HAR などのファイルからのインポートは画面で行います。

## 開発

- 入口は `src/cli.ts` です。`src/commands/` に API を直接呼ぶコマンド、`src/sync/` に同期があります。`src/api.ts` が API クライアント、`src/env.ts` が接続先の設定です。
- ルートの一覧と入力の形は、サーバーの `GET /api/routes` が返します。サーバーにルートを追加すると `riskarm routes` と `riskarm api` でそのまま使えるので、ルートごとのコマンドは追加しません。本文が JSON でない送信だけを `src/commands/upload.ts` に置きます。
- `src/sync/kinds.ts` が種類ごとのファイルの定義、`src/sync/pushers.ts` が送信する API の対応、`src/sync/fields.ts` が項目の説明、`src/sync/agents-file.ts` が同期先の `AGENTS.md` です。
- テストは、本番と同じルートとテスト用の DB、実際の git に対して実行します（`pnpm vitest run --project cli`）。サーバーの API を変更して CLI が追従していない場合は、ここで失敗します。同期先の `AGENTS.md` に書いた API がサーバーのルートにあることも、テストで確かめます。
