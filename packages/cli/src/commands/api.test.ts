import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { domains } from "@riskarm/server/src/db/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { pull } from "../sync/commands";
import { BASE_URL, FAKE_PDF, setupSync } from "../test/sync-harness";
import { apiCommand, type CommandContext, routesCommand, UsageError } from "./api";

// コマンドを本物のルートに対して実行し、サーバーの API の変更への追従漏れを検出する

const DOMAIN = 10;
const IMPORT = `/api/domains/${DOMAIN}/endpoints/import`;
const endpoint = (path: string) => ({ method: "GET", path, source: "manual" });

let sync: Awaited<ReturnType<typeof setupSync>>;
/** 標準出力に出した内容 */
let out: string[];
let ctx: CommandContext;

beforeEach(async () => {
  sync = await setupSync();
  out = [];
  ctx = {
    api: sync.api,
    baseUrl: BASE_URL,
    syncRoot: undefined,
    out: (text) => out.push(text),
    log: (line) => sync.lines.push(line),
    readStdin: async () => "",
  };
  await sync.db.insert(domains).values({ id: DOMAIN, name: "対象サイト" });
});

describe("riskarm api", () => {
  it("JSON の応答を標準出力に出す。メソッドは小文字でも受け付ける", async () => {
    await apiCommand(ctx, ["get", "/api/auth/check"]);
    expect(JSON.parse(out[0])).toMatchObject({ username: "alice" });
  });

  it("メソッド、パス、JSON の誤りは送信せずに止める", async () => {
    await expect(apiCommand(ctx, ["FETCH", "/api/auth/check"])).rejects.toThrow(UsageError);
    await expect(apiCommand(ctx, ["GET", "/auth/check"])).rejects.toThrow(UsageError);
    await expect(apiCommand(ctx, ["POST", IMPORT], { json: "{" })).rejects.toThrow(UsageError);
    await expect(apiCommand(ctx, ["POST", IMPORT], { paginate: true })).rejects.toThrow(UsageError);
    await expect(apiCommand(ctx, ["GET", "/api/../admin"])).rejects.toThrow(UsageError);
    // --json を書き忘れた本文を無視して、本文なしで送らない
    await expect(apiCommand(ctx, ["POST", IMPORT, "{}"])).rejects.toThrow(UsageError);
    await expect(apiCommand(ctx, ["GET", "/api/auth/check"], { json: "{}" })).rejects.toThrow(
      UsageError,
    );
    // 書き込みの後に保存で失敗すると再実行で二重に作成されるので、GET 以外は保存を受け付けない
    await expect(
      apiCommand(ctx, ["POST", IMPORT], { json: "{}", output: join(sync.dir, "out.json") }),
    ).rejects.toThrow(UsageError);
    await expect(
      apiCommand(ctx, ["GET", "/api/domains"], { paginate: true, output: "out.json" }),
    ).rejects.toThrow(UsageError);
    expect(sync.requested).toEqual([]);
  });

  it("--json は文字列、@ファイル、標準入力から読む", async () => {
    const file = join(sync.dir, "endpoints.json");
    await writeFile(file, JSON.stringify({ endpoints: [endpoint("/b")] }));
    ctx.readStdin = async () => JSON.stringify({ endpoints: [endpoint("/c")] });

    await apiCommand(ctx, ["POST", IMPORT], {
      json: JSON.stringify({ endpoints: [endpoint("/a")] }),
    });
    await apiCommand(ctx, ["POST", IMPORT], { json: `@${file}` });
    await apiCommand(ctx, ["POST", IMPORT], { json: "-" });

    expect(out.map((text) => JSON.parse(text).created)).toEqual([1, 1, 1]);
  });

  it("バイナリの応答は --output で保存し、指定が無ければ止める。既存のファイルは --overwrite のときだけ上書きする", async () => {
    const pdf = `/api/reports/domains/${DOMAIN}/pdf`;
    await expect(apiCommand(ctx, ["GET", pdf])).rejects.toThrow(/--output/);

    const output = join(sync.dir, "report.pdf");
    await apiCommand(ctx, ["GET", pdf], { output });
    expect(new Uint8Array(await readFile(output))).toEqual(FAKE_PDF);
    expect(JSON.parse(out[0])).toEqual({ saved: output, bytes: FAKE_PDF.byteLength });

    await expect(apiCommand(ctx, ["GET", pdf], { output })).rejects.toThrow(/--overwrite/);
    await apiCommand(ctx, ["GET", pdf], { output, overwrite: true });
  });

  it("--output の保存先のディレクトリが無ければ、ディレクトリを示して止める。相対パスのときだけ基準を示す", async () => {
    const pdf = `/api/reports/domains/${DOMAIN}/pdf`;
    const absolute = apiCommand(ctx, ["GET", pdf], { output: join(sync.dir, "none", "r.pdf") });
    await expect(absolute).rejects.toThrow(join(sync.dir, "none"));
    await expect(absolute).rejects.not.toThrow(/相対パス/);

    await expect(
      apiCommand(ctx, ["GET", pdf], { output: join("riskarm-none", "r.pdf") }),
    ).rejects.toThrow(/相対パスは実行したディレクトリを基準/);
  });

  it("--paginate は最後のページまで読み、1 件を 1 行で出す", async () => {
    const endpoints = Array.from({ length: 26 }, (_, index) => endpoint(`/p${index}`));
    await apiCommand(ctx, ["POST", IMPORT], { json: JSON.stringify({ endpoints }) });
    out.length = 0;

    await apiCommand(ctx, ["GET", `/api/domains/${DOMAIN}/endpoints?pageSize=25`], {
      paginate: true,
    });
    expect(new Set(out.map((line) => JSON.parse(line).path)).size).toBe(26);

    // 一覧の形（items と total）でない応答は、途中まで出さずに止める
    await expect(apiCommand(ctx, ["GET", "/api/auth/check"], { paginate: true })).rejects.toThrow(
      /items/,
    );
  });
});

describe("書き込みの後の取得", () => {
  const importOne = (path: string, options = {}) =>
    apiCommand(ctx, ["POST", IMPORT], {
      json: JSON.stringify({ endpoints: [endpoint(path)] }),
      ...options,
    });
  const endpointFile = (id: number) =>
    readFile(join(sync.dir, `domains/${DOMAIN}/endpoints/${id}.md`), "utf8");

  beforeEach(async () => {
    await pull(sync.context);
    ctx.syncRoot = sync.dir;
    sync.lines.length = 0;
  });

  it("同期先の中では取得まで行い、取得の表示を標準出力に混ぜない", async () => {
    await importOne("/a");
    expect(await endpointFile(1)).toContain("path: /a");
    // 標準出力は応答だけにして、jq などにそのまま渡せるようにする
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]).created).toBe(1);
    expect(sync.lines.length).toBeGreaterThan(0);
  });

  it("--no-pull を付けたときと、GET では取得しない", async () => {
    await importOne("/a", { noPull: true });
    await apiCommand(ctx, ["GET", "/api/auth/check"]);
    await expect(endpointFile(1)).rejects.toThrow();
    expect(sync.lines).toEqual([]);
  });

  it("同期先の .env が別の接続先を指すときは取得しない", async () => {
    await writeFile(join(sync.dir, ".env"), "RISKARM_URL=https://other.example\n");
    await importOne("/a");
    await expect(endpointFile(1)).rejects.toThrow();
    expect(sync.lines).toEqual([expect.stringMatching(/接続先/)]);
  });

  it("取得に失敗しても、成功した書き込みを失敗にしない", async () => {
    sync.failNextSync();
    await importOne("/a");
    expect(JSON.parse(out[0]).created).toBe(1);
    expect(sync.lines).toEqual([expect.stringMatching(/riskarm pull/)]);
  });
});

describe("riskarm routes", () => {
  it("ルートの一覧を 1 行ずつ出し、ルートを指定すると入力の形を出す", async () => {
    await routesCommand(ctx, []);
    expect(out).toContain("POST /api/domains/:domainId/endpoints/import");

    out.length = 0;
    await routesCommand(ctx, ["post", "/api/domains/:domainId/endpoints/import"]);
    expect(JSON.parse(out[0]).json.properties).toHaveProperty("endpoints");

    await expect(routesCommand(ctx, ["POST"])).rejects.toThrow(UsageError);
  });
});
