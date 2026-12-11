import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  pageSizeOptions,
  type RouteDetail,
  type RouteSummary,
  stripAttachmentSignatures,
} from "@riskarm/shared";
import type { RiskarmApi } from "../api";
import { writeLocalFile } from "../files";
import { pull } from "../sync/commands";

/** 引数の誤り。入口が使い方の誤りの終了コードで終わる */
export class UsageError extends Error {}

export type CommandContext = {
  api: RiskarmApi;
  /** 接続先。同期先の .env が別の接続先を指すときに、取得を止めるために使う */
  baseUrl: string;
  /** 実行した場所が属する同期先の最上位。同期先の外なら undefined */
  syncRoot: string | undefined;
  /** 応答を標準出力に出す。スクリプトが読むので、応答以外は出さない */
  out: (text: string) => void;
  /** 取得の表示と案内を標準エラー出力に出す */
  log: (line: string) => void;
  readStdin: () => Promise<string>;
};

export type ApiOptions = {
  /** 本文の JSON。`-` は標準入力、`@パス` はファイルから読む */
  json?: string;
  /** 応答を保存するパス */
  output?: string;
  overwrite?: boolean;
  /** 一覧の API を最後のページまで読む */
  paginate?: boolean;
  /** 書き込みの後に取得しない */
  noPull?: boolean;
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Riskarm の API を 1 回呼び、応答を標準出力に出すか、ファイルに保存する */
export async function apiCommand(
  ctx: CommandContext,
  [rawMethod, path, ...extra]: string[],
  options: ApiOptions = {},
): Promise<void> {
  const method = rawMethod?.toUpperCase();
  // .. で /api/ の外へ出るパスは、サブパス配信のときに同じオリジンの別のアプリへトークンを送る
  // --json を書き忘れた本文などの余分な引数を無視して、本文なしで送らない
  if (
    extra.length > 0 ||
    !method ||
    !METHODS.includes(method) ||
    !path ||
    !new URL(path, "http://localhost").pathname.startsWith("/api/") ||
    !path.startsWith("/api/")
  ) {
    throw new UsageError(
      `riskarm api <${METHODS.join("|")}> </api/ で始まるパス> の形で指定してください。本文は --json で渡します。パスは riskarm routes で調べられます`,
    );
  }
  const isGet = method === "GET";
  if (isGet && options.json !== undefined) {
    throw new UsageError("GET には --json を付けられません。条件はパスのクエリに書いてください");
  }
  // 書き込みの後に保存で失敗すると、応答を失ったまま再実行されて二重に作成される
  if (!isGet && (options.output !== undefined || options.paginate)) {
    throw new UsageError(
      "--output と --paginate は GET だけで使えます。GET 以外の応答は、標準出力をファイルに書き出してください",
    );
  }
  if (options.paginate && options.output !== undefined) {
    throw new UsageError(
      "--paginate と --output は一緒に使えません。標準出力をファイルに書き出してください",
    );
  }
  const json = options.json === undefined ? undefined : await readJson(ctx, options.json);

  if (options.paginate) {
    await paginate(ctx, path);
    return;
  }

  const res = await ctx.api.request(method, path, { json });
  const data = await res.arrayBuffer();
  // 書き込みは成功しているので、応答の出力で失敗しても取得まで済ませておく
  if (!isGet && !options.noPull) await pullAfterWrite(ctx);

  const type = res.headers.get("Content-Type") ?? "";
  if (options.output !== undefined) {
    await writeLocalFile(options.output, data, options.overwrite ?? false);
    ctx.out(JSON.stringify({ saved: options.output, bytes: data.byteLength }));
  } else if (/json|^text\//.test(type)) {
    // 添付 URL の署名は15分で切れ、本文に貼り戻すと期限切れの URL が残るので、署名のない URL を出す
    ctx.out(stripAttachmentSignatures(new TextDecoder().decode(data)) ?? "");
  } else if (data.byteLength > 0) {
    throw new Error(
      `${method} ${path} の応答は ${type || "種類の分からないデータ"} です。--output <パス> を付けて保存してください`,
    );
  }
}

async function readJson(ctx: CommandContext, value: string): Promise<unknown> {
  const text =
    value === "-"
      ? await ctx.readStdin()
      : value.startsWith("@")
        ? await readFile(value.slice(1), "utf8")
        : value;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`--json の値を JSON として読めません: ${(error as Error).message}`);
  }
}

async function paginate(ctx: CommandContext, path: string): Promise<void> {
  const pageSize = Number(
    new URL(path, "http://localhost").searchParams.get("pageSize") ?? Math.max(...pageSizeOptions),
  );
  for (let page = 1; ; page++) {
    const body = await ctx.api.json<{ items?: unknown; total?: unknown }>("GET", path, {
      query: { page, pageSize },
    });
    if (!Array.isArray(body.items) || typeof body.total !== "number") {
      throw new Error(
        `GET ${path} の応答に items と total がありません。--paginate は一覧の API だけで使えます`,
      );
    }
    for (const item of body.items) {
      ctx.out(stripAttachmentSignatures(JSON.stringify(item)) ?? "");
    }
    if (body.items.length === 0 || page * pageSize >= body.total) return;
  }
}

/**
 * 同期先の中で実行したときは、書き込みの結果がファイルに現れるよう取得して取り込む。
 * 書き込みは成功しているので、取得しなかった理由と取得の失敗は表示だけにする
 */
export async function pullAfterWrite({ api, baseUrl, syncRoot, log }: CommandContext) {
  if (!syncRoot) return;
  try {
    const envFile = await readFile(join(syncRoot, ".env"), "utf8").catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    });
    // 環境変数が .env より優先されるので、別のサーバーの内容で同期先を上書きしない
    const fileUrl = parseEnv(envFile).RISKARM_URL;
    if (fileUrl && new URL(fileUrl).origin !== new URL(baseUrl).origin) {
      log(
        `同期先の .env の接続先（${fileUrl}）が今の接続先（${baseUrl}）と違うので、取得していません`,
      );
      return;
    }
    await pull({ api, dir: syncRoot, log });
  } catch (error) {
    log(
      `取得に失敗しました: ${(error as Error).message}。ファイルを編集する前に riskarm pull を実行してください`,
    );
  }
}

/** ルートの一覧か、1 つのルートの入力の形（JSON Schema）を出す */
export async function routesCommand(ctx: CommandContext, [method, path]: string[]): Promise<void> {
  if (method === undefined) {
    const routes = await ctx.api.json<RouteSummary[]>("GET", "/api/routes");
    for (const route of routes) ctx.out(`${route.method} ${route.path}`);
    return;
  }
  if (path === undefined) {
    throw new UsageError(
      "riskarm routes <メソッド> <パス> の形で指定してください。パスは riskarm routes の一覧の書き方（:domainId など）のまま書きます",
    );
  }
  const detail = await ctx.api.json<RouteDetail>("GET", "/api/routes", {
    query: { method: method.toUpperCase(), path },
  });
  ctx.out(JSON.stringify(detail, null, 2));
}
