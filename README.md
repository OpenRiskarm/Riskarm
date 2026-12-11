<p align="center">
  <img src=".github/assets/banner.png" alt="Riskarm の Finding の一覧。左はライトのテーマ、右はダークのテーマ" width="100%">
</p>

<h1 align="center">Riskarm</h1>

<p align="center">Web アプリケーションの脆弱性診断を管理するツール</p>

<p align="center">
  <a href="LICENSE"><img alt="ライセンス AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
</p>

<p align="center">
  <a href="https://openriskarm.github.io/Riskarm/"><strong>デモを開く</strong></a> ·
  <a href="#セットアップ">セットアップ</a> ·
  <a href="packages/cli/README.md">CLI</a> ·
  <a href="CONTRIBUTING.md">コントリビューション</a>
</p>

## デモ

**https://openriskarm.github.io/Riskarm/**

インストールせずに、ブラウザで試せます。ユーザー名 `admin`、パスワード `Password123!` でログインしてください。

データは使っているブラウザにだけ保存されます。画面の上の「デモのデータを初期化」を押すと、最初の状態に戻ります。サーバーで PDF を生成する機能と、CLI からの接続はデモでは使えません。

## 機能

<table>
  <tr>
    <td width="50%">
      <strong>診断項目のマトリクス</strong><br>
      診断観点とエンドポイントの組み合わせごとに、結果と進捗を記録します。
    </td>
    <td width="50%">
      <strong>Finding</strong><br>
      危険度を被害度と実現度から決め、診断からレビューまでの進捗を管理します。
    </td>
  </tr>
  <tr>
    <td>
      <a href=".github/assets/overview-light.png">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset=".github/assets/overview-dark.png">
          <img src=".github/assets/overview-light.png" alt="ドメインの概要に表示した診断項目のマトリクス">
        </picture>
      </a>
    </td>
    <td>
      <a href=".github/assets/finding-light.png">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset=".github/assets/finding-dark.png">
          <img src=".github/assets/finding-light.png" alt="Finding の詳細">
        </picture>
      </a>
    </td>
  </tr>
  <tr>
    <td>
      <strong>認可マトリクス</strong><br>
      ロールごとのアクセスの期待と結果を並べ、異なる箇所を示します。
    </td>
    <td>
      <strong>報告書</strong><br>
      報告書を PDF と Markdown で、脆弱性リストを PDF、Markdown、CSV で出力します。
    </td>
  </tr>
  <tr>
    <td>
      <a href=".github/assets/authz-light.png">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset=".github/assets/authz-dark.png">
          <img src=".github/assets/authz-light.png" alt="認可マトリクス">
        </picture>
      </a>
    </td>
    <td>
      <a href=".github/assets/report-light.png">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset=".github/assets/report-dark.png">
          <img src=".github/assets/report-light.png" alt="報告書のプレビュー">
        </picture>
      </a>
    </td>
  </tr>
</table>

ほかに、次の機能があります。

- 診断観点と、Finding のテンプレートのライブラリ
- 遷移フロー、診断用アカウント、スキャン記録の登録
- 更新履歴と、削除した項目の復元
- Discord への通知
- [CLI](packages/cli/README.md)（`riskarm`）による、手元の git リポジトリとのデータの同期

## セットアップ

Node.js（バージョンは `.node-version`）と pnpm を使います。

```sh
pnpm install
cp packages/server/.env.example packages/server/.env
cp packages/server/wrangler.toml.example packages/server/wrangler.toml
```

`packages/server/.env` の `JWT_SECRET` と `ATTACHMENT_SIGNING_KEY` に、別々のランダムな値（`openssl rand -base64 48` など）を設定してから起動します。D1 と R2 は wrangler を使って手元で再現します。

```sh
pnpm --filter @riskarm/server db:migrate:local
pnpm --filter @riskarm/server db:seed:local
pnpm dev
```

http://localhost:5173 を開き、`admin` / `Password123!` でログインします。

## テスト

```sh
pnpm exec biome check .
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e        # build し、手元の D1 を作り直してから実行する
pnpm test:e2e:demo   # デモを build してから実行する
```

デモは `pnpm build:demo` で build し、`pnpm --filter @riskarm/demo preview` で http://localhost:4173/Riskarm/ に配信します。README の画像は `pnpm --filter @riskarm/demo readme-images` で作り直せます。

## 構成

| ディレクトリ | 内容 |
|---|---|
| `packages/client` | 画面（React、Vite、TanStack Query、Tailwind CSS） |
| `packages/server` | API（Cloudflare Workers、Hono、Drizzle ORM、D1、R2） |
| `packages/shared` | client と server で共有するスキーマ（Zod）と処理 |
| `packages/cli` | CLI |
| `packages/demo` | デモ。server を Service Worker で動かし、データを SQLite（sql.js）と IndexedDB に保存する |
| `e2e`、`e2e-demo` | Playwright の e2e テスト |

## デプロイ

Cloudflare Workers に、D1、R2、Browser Rendering（PDF の生成）を使ってデプロイします。

1. D1 のデータベースと R2 のバケットを作り、`packages/server/wrangler.toml` の `<...>` を書き換えます。作成のコマンドは `wrangler.toml.example` の冒頭にあります。
2. スキーマを適用してデプロイし、シークレットを設定します。

   ```sh
   pnpm --filter @riskarm/server db:migrate:production
   pnpm build
   pnpm --filter @riskarm/server deploy:production
   pnpm --filter @riskarm/server exec wrangler secret put JWT_SECRET --env production
   pnpm --filter @riskarm/server exec wrangler secret put ATTACHMENT_SIGNING_KEY --env production
   ```

3. Cloudflare の Dashboard で、Worker の変数 `APP_BASE_URL`（通知のリンクと PDF の描画に使う URL）を設定します。
4. `packages/server/.env` の `SEED_PASSWORD` に 16 文字以上のパスワードを設定し、最初の管理者 `admin` を作ります。

   ```sh
   pnpm --filter @riskarm/server db:seed:production
   ```

<details>
<summary>プレビューの環境を使う場合</summary>

`wrangler.toml` の `[[env.production.previews.*]]` に、`[env.dev]` と同じデータベースとバケットを書いてから、次を実行します。

```sh
pnpm --filter @riskarm/server db:migrate:dev
# JWT_SECRET、ATTACHMENT_SIGNING_KEY、APP_BASE_URL のそれぞれを設定する
pnpm --filter @riskarm/server exec wrangler preview base-config secret put <NAME> --env production
# 最初の管理者を作る（パスワードは SEED_PASSWORD）
pnpm --filter @riskarm/server exec tsx scripts/seed.ts --out seed.dev.remote.sql --admin-only
pnpm --filter @riskarm/server exec wrangler d1 execute riskarm-d1-dev --env dev --remote --file=seed.dev.remote.sql
# プレビューを作る
pnpm build
pnpm --filter @riskarm/server exec wrangler preview --env production
```

</details>

## ライセンス

[GNU Affero General Public License v3.0](LICENSE)。Pull Request には [CLA](CLA.md) への同意が必要です。詳しくは [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。
