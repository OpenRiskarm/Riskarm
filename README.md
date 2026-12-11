# Riskarm

Riskarm は、Web アプリケーションの脆弱性診断を管理するツールです。

- 診断対象のドメイン、エンドポイント、遷移フロー、診断用アカウントを登録します。
- 診断観点とエンドポイントから診断項目を作り、進捗を管理します。認可マトリクスで、ロールごとのアクセスの期待と結果を記録します。
- Finding を作成し、診断からレビューまでの進捗を管理します。よく使う内容はテンプレートにできます。
- 報告書を作成し、PDF で出力します。
- CLI（`riskarm`）で、データを手元の git リポジトリに同期して編集できます（[packages/cli/README.md](packages/cli/README.md)）。

## 構成

| ディレクトリ | 内容 |
|---|---|
| `packages/client` | 画面。React、Vite、TanStack Query、React Hook Form、Tailwind CSS |
| `packages/server` | API。Cloudflare Workers、Hono、Drizzle ORM、D1、R2、Browser Rendering（PDF） |
| `packages/shared` | client と server で共有するスキーマ（Zod）と処理 |
| `packages/cli` | CLI |
| `e2e` | Playwright の e2e テスト |

## セットアップ

Node.js（バージョンは `.node-version`）と pnpm が必要です。

```sh
pnpm install
cp packages/server/.env.example packages/server/.env
cp packages/server/wrangler.toml.example packages/server/wrangler.toml
```

`packages/server/.env` の `JWT_SECRET` と `ATTACHMENT_SIGNING_KEY` に、それぞれ別のランダムな値（`openssl rand -base64 48` など）を設定します。

ローカルの D1 にスキーマとサンプルデータを入れて、起動します。D1 と R2 は wrangler がローカルで再現します。

```sh
pnpm --filter @riskarm/server db:migrate:local
pnpm --filter @riskarm/server db:seed:local
pnpm dev
```

画面は http://localhost:5173 で開きます。サンプルデータのユーザーとパスワードは `packages/server/scripts/seed.ts` にあります。

## テスト

```sh
pnpm exec biome check .
pnpm typecheck
pnpm test
pnpm test:e2e
```

`pnpm test` と `pnpm test:e2e` は `packages/server/wrangler.toml` を読むので、先に `wrangler.toml.example` をコピーしてください。`pnpm test:e2e` の前に `pnpm exec playwright install chromium` でブラウザを入れます。`pnpm test:e2e` は、ビルドしてローカルの D1 を作り直してから実行します。

## デプロイ

Cloudflare Workers に、D1、R2、Browser Rendering を使ってデプロイします。

1. D1 のデータベースと R2 のバケットを作り、`packages/server/wrangler.toml` の `[env.*]` にある `<...>` をすべて書き換えます。プレビュー用の `[[env.production.previews.*]]` には、`[env.dev]` と同じデータベースとバケットを書きます。作成のコマンドは `wrangler.toml.example` の冒頭にあります。
2. スキーマを適用し、ビルドしてデプロイします。

   ```sh
   pnpm --filter @riskarm/server db:migrate:production
   pnpm build
   pnpm --filter @riskarm/server deploy:production
   ```

3. シークレットを設定します。

   ```sh
   pnpm --filter @riskarm/server exec wrangler secret put JWT_SECRET --env production
   pnpm --filter @riskarm/server exec wrangler secret put ATTACHMENT_SIGNING_KEY --env production
   ```

   `APP_BASE_URL`（通知のリンクと PDF の描画に使う URL）は、Cloudflare の Dashboard で Worker の変数として設定します。

   プレビューを使う場合は、次の手順も行います。
   - `pnpm --filter @riskarm/server db:migrate:dev` でプレビューのデータベースにスキーマを適用します。
   - シークレットと `APP_BASE_URL` を `pnpm --filter @riskarm/server exec wrangler preview base-config secret put <NAME> --env production` で設定します。
   - 最初の管理者を `pnpm --filter @riskarm/server exec tsx scripts/seed.ts --out seed.dev.remote.sql --admin-only` と `pnpm --filter @riskarm/server exec wrangler d1 execute riskarm-d1-dev --env dev --remote --file=seed.dev.remote.sql` で作ります。パスワードは 4 と同じく `packages/server/.env` の `SEED_PASSWORD` に設定します。
   - `pnpm build` の後に `pnpm --filter @riskarm/server exec wrangler preview --env production` でプレビューを作ります。
4. 最初の管理者 `admin` を作ります。`packages/server/.env` の `SEED_PASSWORD` に 16 文字以上のパスワードを設定してから実行します。

   ```sh
   pnpm --filter @riskarm/server db:seed:production
   ```

## ライセンス

[GNU Affero General Public License v3.0](LICENSE)

## コントリビューション

[CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。
