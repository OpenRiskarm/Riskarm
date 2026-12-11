# コントリビューション

## CLA

Pull Request をマージするには、[CLA](CLA.md)（コントリビュータ ライセンス契約）への同意が必要です。最初の Pull Request を作ると、同意の方法を書いたコメントが CLA の bot から投稿されます。

## 変更の前に

- データベースのスキーマ（`packages/server/src/db/schema/` と `packages/server/src/db/migrations/`）を変える場合は、先に issue で相談してください。migration の番号はメンテナが調整します。
- 大きな変更も、先に issue で相談してください。

## Pull Request

Pull Request を作る前に、次のコマンドが成功することを確かめてください。

```sh
pnpm exec biome check .
pnpm typecheck
pnpm test
```

画面や API の動作を変えた場合は、`pnpm test:e2e` も実行してください。セットアップの手順は [README.md](README.md) にあります。

Pull Request は squash でマージします。
