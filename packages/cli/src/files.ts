import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";

/** 上限を超えるファイルは送信前に止め、サーバーの 413 より分かりやすい文面にする */
export async function readLocalFile(
  path: string,
  maxBytes: number,
): Promise<{ data: Buffer; name: string }> {
  const info = await stat(path);
  if (!info.isFile()) {
    throw new Error(`${path} はファイルではありません`);
  }
  if (info.size > maxBytes) {
    throw new Error(
      `${path} は ${info.size} バイトで、上限の ${maxBytes} バイトを超えています。分割するか不要な部分を削除してください`,
    );
  }
  return { data: await readFile(path), name: basename(path) };
}

/** 既存のファイルは overwrite のときだけ上書きする */
export async function writeLocalFile(
  path: string,
  data: ArrayBuffer,
  overwrite: boolean,
): Promise<void> {
  try {
    await writeFile(path, Buffer.from(data), { flag: overwrite ? "w" : "wx" });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      throw new Error(`${path} は既にあります。上書きするときは --overwrite を付けてください`, {
        cause: error,
      });
    }
    if (code === "ENOENT") {
      throw new Error(
        `${path} の保存先のディレクトリ ${dirname(resolve(path))} がありません。ディレクトリを作るか、別のパスを指定してください${isAbsolute(path) ? "" : "（相対パスは実行したディレクトリを基準にします）"}`,
        { cause: error },
      );
    }
    throw error;
  }
}
