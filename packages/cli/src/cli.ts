#!/usr/bin/env node
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { RiskarmApi } from "./api";
import { apiCommand, type CommandContext, routesCommand, UsageError } from "./commands/api";
import { uploadCommand } from "./commands/upload";
import { ConfigError, readConnection } from "./env";
import { diff, newFile, pull, push, type SyncContext, status, watch } from "./sync/commands";
import { findSyncRoot } from "./sync/git";

const USAGE = `使い方: riskarm <コマンド>

接続先は環境変数か .env の RISKARM_URL と RISKARM_TOKEN で指定します。
終了コードは、成功が 0、実行時の失敗（API のエラー、通信、ファイル）が 1、引数の形式と設定の誤りが 2 です。
失敗の原因を調べるときは、環境変数 RISKARM_DEBUG=1 でスタックトレースを出します。

同期（空のディレクトリ、または riskarm pull で作成したディレクトリで実行します）

  pull                サーバーの変更を取得し、作業ツリーに取り込む
  watch               動き続けて、定期的に取得する（送信はしない）
      --interval <秒>       バージョンの記録を読む間隔（既定 300）
      --full-interval <秒>  履歴の無い種類を読み直す間隔（既定 3600）
  status              ローカルの変更と、取り込んでいないサーバーの変更を示す
  diff [パス...]      最新のサーバーの内容と作業ツリーの差分を示す
  new <種類> [名前]   新規のファイルを、主な項目を並べた内容で作る（送信はしない）
      --domain <ID>         ドメインに属する種類の、所属するドメインの ID
                            種類: finding、template、domain、endpoint、flow、role、credential、
                            scanRun、perspective、attribute
                            （例: riskarm new finding --domain 10 new-xss）
  push [パス...]      ローカルの変更をサーバーに送信する
      --delete              パスに指定した、削除したファイルを、サーバーからも削除する
                            （例: riskarm push --delete templates/12.md）

API の直接の呼び出し（どのディレクトリでも実行できます。応答は標準出力、それ以外の表示は標準エラー出力に出ます）

  api <メソッド> <パス>   API を呼び、応答を出す。クエリはパスに書く
      --json <値>           本文の JSON。- は標準入力、@<パス> はファイルから読む
      -o, --output <パス>   GET の応答をファイルに保存する（PDF などのバイナリの応答では必須）
      --overwrite           --output のファイルが既にあるときに上書きする
      --paginate            GET の一覧の API を最後のページまで読み、1 件を 1 行の JSON で出す
      --no-pull             同期先の中で実行したときに、書き込みの後の取得を行わない
                            （続けて何度も呼ぶときに付け、最後に riskarm pull を 1 回実行する）
                            例: riskarm api GET /api/domains/10/endpoints --paginate
                                riskarm api POST /api/domains/10/endpoints/import --json @endpoints.json
                                riskarm api GET /api/reports/domains/10/pdf -o report.pdf
  routes                  API のルートを、メソッドとパスの 1 行ずつで示す
  routes <メソッド> <パス>  ルートの入力の形（param、query、json の JSON Schema）を示す
                            （例: riskarm routes POST /api/domains/:domainId/findings）
  upload image <ファイル>   画像をアップロードし、本文に貼る Markdown を出す
      --alt <文>            代替テキスト（既定はファイル名）
  upload scan-file <スキャン記録のID> <ファイル>
                          スキャン結果のファイルをスキャン記録に添付する
      --name <名前>         保存するファイル名（既定はローカルのファイル名）
`;

/** 同期先の外でも、git が無い環境でも動かすコマンド */
const API_COMMANDS = ["api", "routes", "upload"];

function fail(message: string): never {
  console.error(`[riskarm] ${message}`);
  process.exit(2);
}

function readSeconds(name: string, value: string): number {
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 1) {
    fail(`--${name} は 1 以上の整数（秒）で指定してください: ${value}`);
  }
  return seconds;
}

async function main(): Promise<void> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse();
  } catch (error) {
    fail(`${(error as Error).message}\n\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  const [command, ...args] = positionals;
  if (values.help || command === undefined) {
    console.log(USAGE);
    return;
  }

  // サーバーに接続しないので、接続先の設定が無くても動かす
  if (command === "new") {
    const [kind, name] = args;
    if (kind === undefined) fail(`種類を指定してください\n\n${USAGE}`);
    const domainId = values.domain === undefined ? undefined : Number(values.domain);
    if (domainId !== undefined && !(Number.isInteger(domainId) && domainId > 0)) {
      fail(`--domain はドメインの ID（正の整数）で指定してください: ${values.domain}`);
    }
    await newFile(
      { dir: process.cwd(), log: (line) => console.log(line) },
      { kind, domainId, name },
    );
    return;
  }

  const syncRoot = await findSyncRoot(process.cwd()).catch((error: unknown) => {
    if (!API_COMMANDS.includes(command)) throw error;
    return undefined;
  });
  // サブディレクトリから実行しても、同期先の最上位の .env を読む
  const { baseUrl, token } = readConnection(syncRoot);
  const api = new RiskarmApi(baseUrl, token);
  const context: SyncContext = { api, dir: process.cwd(), log: (line) => console.log(line) };
  const commandContext: CommandContext = {
    api,
    baseUrl,
    syncRoot,
    out: (output) => process.stdout.write(output.endsWith("\n") ? output : `${output}\n`),
    log: (line) => console.error(line),
    readStdin: () => text(process.stdin),
  };
  const noPull = values["no-pull"];

  switch (command) {
    case "api":
      await apiCommand(commandContext, args, { ...values, noPull });
      return;
    case "routes":
      await routesCommand(commandContext, args);
      return;
    case "upload":
      await uploadCommand(commandContext, args, { ...values, noPull });
      return;
    case "pull":
      await pull(context);
      return;
    case "watch": {
      const controller = new AbortController();
      process.once("SIGINT", () => controller.abort());
      process.once("SIGTERM", () => controller.abort());
      await watch(context, {
        interval: readSeconds("interval", values.interval),
        fullInterval: readSeconds("full-interval", values["full-interval"]),
        signal: controller.signal,
      });
      return;
    }
    case "status":
      await status(context);
      return;
    case "diff":
      await diff(context, args);
      return;
    case "push": {
      const outcomes = await push(context, { paths: args, delete: values.delete });
      // 送信できなかったファイルがあるときは、スクリプトやエージェントが気付けるよう失敗で終わる
      if (outcomes.some((outcome) => ["conflict", "invalid", "failed"].includes(outcome.status))) {
        process.exitCode = 1;
      }
      return;
    }
    default:
      fail(`コマンド ${command} はありません\n\n${USAGE}`);
  }
}

function parse() {
  return parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      delete: { type: "boolean", default: false },
      domain: { type: "string" },
      interval: { type: "string", default: "300" },
      "full-interval": { type: "string", default: "3600" },
      json: { type: "string" },
      output: { type: "string", short: "o" },
      overwrite: { type: "boolean", default: false },
      paginate: { type: "boolean", default: false },
      "no-pull": { type: "boolean", default: false },
      alt: { type: "string" },
      name: { type: "string" },
    },
  });
}

// 出力を受ける側（head など）が先に閉じたときは、残りを出さずに正常に終わる
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  console.error(`[riskarm] 標準出力に書き込めませんでした: ${error.message}`);
  process.exit(1);
});

main().catch((error: unknown) => {
  if (error instanceof ConfigError || error instanceof UsageError) fail(error.message);
  console.error(`[riskarm] ${(error as Error).message}`);
  // 原因を調べるときは、RISKARM_DEBUG=1 でスタックと cause も出す
  if (process.env.RISKARM_DEBUG) console.error(error);
  process.exit(1);
});
