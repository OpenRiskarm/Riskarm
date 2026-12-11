import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domains, scanRuns } from "@riskarm/server/src/db/schema";
import { MAX_FILE_SIZE } from "@riskarm/shared";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { pull } from "../sync/commands";
import { alice, BASE_URL, setupSync } from "../test/sync-harness";
import { apiCommand, type CommandContext, UsageError } from "./api";
import { uploadCommand } from "./upload";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

let sync: Awaited<ReturnType<typeof setupSync>>;
let out: string[];
let ctx: CommandContext;
/** 送るファイルと保存先を置く、同期先の外のディレクトリ */
let tmp: string;
const file = (name: string) => join(tmp, name);

beforeEach(async () => {
  sync = await setupSync();
  tmp = await mkdtemp(join(tmpdir(), "riskarm-upload-"));
  onTestFinished(() => rm(tmp, { recursive: true, force: true }));
  out = [];
  ctx = {
    api: sync.api,
    baseUrl: BASE_URL,
    syncRoot: undefined,
    out: (text) => out.push(text),
    log: (line) => sync.lines.push(line),
    readStdin: async () => "",
  };
});

describe("riskarm upload image", () => {
  it("署名のない Markdown を返し、その URL から画像を保存できる", async () => {
    await writeFile(file("screenshot.png"), PNG);
    await uploadCommand(ctx, ["image", file("screenshot.png")], { alt: "検索[結果]" });
    // サーバーは応答の添付 URL に期限付きの署名を付けるが、本文に貼る Markdown には付けない
    const { markdown } = JSON.parse(out[0]);
    const [, url] = markdown.match(/^!\[検索結果\]\((\/api\/attachments\/[^)?]+)\)$/);

    await apiCommand(ctx, ["GET", url], { output: file("saved.png") });
    expect(new Uint8Array(await readFile(file("saved.png")))).toEqual(PNG);
  });

  it("上限を超えるファイルと、画像でない形式のファイルは送らない", async () => {
    await writeFile(file("large.png"), new Uint8Array(MAX_FILE_SIZE + 1));
    await writeFile(file("note.txt"), "x");
    await expect(uploadCommand(ctx, ["image", file("large.png")])).rejects.toThrow(/上限/);
    await expect(uploadCommand(ctx, ["image", file("note.txt")])).rejects.toThrow(/形式/);
    await expect(uploadCommand(ctx, ["image"])).rejects.toThrow(UsageError);
    await expect(uploadCommand(ctx, ["video", file("note.txt")])).rejects.toThrow(UsageError);
    expect(sync.requested).toEqual([]);
  });
});

describe("riskarm upload scan-file", () => {
  beforeEach(async () => {
    await sync.db.insert(domains).values({ id: 10, name: "対象サイト" });
    await sync.db.insert(scanRuns).values({
      id: 1,
      domainId: 10,
      tool: "nuclei",
      executedAt: "2026-10-01T00:00:00.000Z",
      createdByUserId: alice.id,
    });
    await writeFile(file("nuclei.json"), '{"findings":[]}');
  });

  it("添付したファイルを、api で保存して削除できる", async () => {
    await uploadCommand(ctx, ["scan-file", "1", file("nuclei.json")], { name: "result.json" });
    const uploaded = JSON.parse(out[0]);
    expect(uploaded).toMatchObject({ filename: "result.json", size: 15 });

    const path = `/api/scan-runs/1/files/${uploaded.id}`;
    await apiCommand(ctx, ["GET", path], { output: file("downloaded.json") });
    expect(await readFile(file("downloaded.json"), "utf8")).toBe('{"findings":[]}');

    await apiCommand(ctx, ["DELETE", path]);
    await expect(apiCommand(ctx, ["GET", path], { output: file("deleted.json") })).rejects.toThrow(
      /404/,
    );
  });

  it("同期先の中では、添付の後に取得する", async () => {
    await pull(sync.context);
    ctx.syncRoot = sync.dir;
    await uploadCommand(ctx, ["scan-file", "1", file("nuclei.json")]);
    expect(await sync.read("domains/10/scan-runs/1.md")).toContain("nuclei.json");
  });

  it("スキャン記録の ID が正の整数でなければ送らない", async () => {
    await expect(uploadCommand(ctx, ["scan-file", "x", file("nuclei.json")])).rejects.toThrow(
      UsageError,
    );
    expect(sync.requested).toEqual([]);
  });
});
