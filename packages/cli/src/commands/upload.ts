import { extname } from "node:path";
import {
  ALLOWED_IMAGE_FORMATS_LABEL,
  MAX_FILE_SIZE,
  MAX_SCAN_FILE_SIZE,
  MIME_TO_EXTENSION,
  type ScanRunFile,
  type UploadResponse,
} from "@riskarm/shared";
import { readLocalFile } from "../files";
import { type CommandContext, pullAfterWrite, UsageError } from "./api";

export type UploadOptions = {
  /** 画像の代替テキスト。省略するとファイル名 */
  alt?: string;
  /** スキャン結果を保存するファイル名。省略するとローカルのファイル名 */
  name?: string;
  noPull?: boolean;
};

const EXTENSION_TO_MIME: Record<string, string> = {
  ...Object.fromEntries(Object.entries(MIME_TO_EXTENSION).map(([mime, ext]) => [ext, mime])),
  ".jpeg": "image/jpeg",
};

const USAGE =
  "riskarm upload image <ファイル> か riskarm upload scan-file <スキャン記録のID> <ファイル> の形で指定してください";

/** ローカルのファイルを送る。本文が JSON でないので、api コマンドでは送れない */
export async function uploadCommand(
  ctx: CommandContext,
  [kind, ...args]: string[],
  options: UploadOptions = {},
): Promise<void> {
  if (kind === "image" && args.length === 1) return uploadImage(ctx, args[0], options);
  if (kind === "scan-file" && args.length === 2) {
    const scanRunId = Number(args[0]);
    if (!Number.isInteger(scanRunId) || scanRunId < 1) {
      throw new UsageError(`スキャン記録の ID は正の整数で指定してください: ${args[0]}`);
    }
    return uploadScanFile(ctx, scanRunId, args[1], options);
  }
  throw new UsageError(USAGE);
}

/** 画像を送り、Finding などの本文に貼る Markdown を出す */
async function uploadImage(ctx: CommandContext, path: string, { alt }: UploadOptions) {
  const type = EXTENSION_TO_MIME[extname(path).toLowerCase()];
  if (!type) {
    throw new Error(
      `${path} の形式はアップロードできません。${ALLOWED_IMAGE_FORMATS_LABEL} にしてください`,
    );
  }
  const { data, name } = await readLocalFile(path, MAX_FILE_SIZE);
  const form = new FormData();
  form.append("file", new File([new Uint8Array(data)], name, { type }));
  const { url } = await ctx.api.json<UploadResponse>("POST", "/api/attachments", { body: form });
  // 応答の URL には15分で切れる署名が付く。保存時に取り除かない本文もあるので、貼る前に外す
  const markdown = `![${(alt ?? name).replace(/[[\]]/g, "")}](${url.split("?")[0]})`;
  ctx.out(JSON.stringify({ markdown }));
}

/** スキャン結果のファイルをスキャン記録に添付する */
async function uploadScanFile(
  ctx: CommandContext,
  scanRunId: number,
  path: string,
  { name, noPull }: UploadOptions,
) {
  const file = await readLocalFile(path, MAX_SCAN_FILE_SIZE);
  // サーバーは本文を R2 へストリームで書き込み、Content-Length がないと 411 を返す
  const uploaded = await ctx.api.json<ScanRunFile>("POST", `/api/scan-runs/${scanRunId}/files`, {
    query: { name: name ?? file.name },
    body: new Uint8Array(file.data),
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(file.data.byteLength),
    },
  });
  ctx.out(JSON.stringify(uploaded));
  if (!noPull) await pullAfterWrite(ctx);
}
