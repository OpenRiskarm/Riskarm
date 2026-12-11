import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { buildMarkdownArchive } from "./markdown-archive";

const PRESENT = "0b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.png";
const MISSING = "1b6c3c55-4a8e-4d3c-9a36-2a6b3f7a1c11.jpg";

describe("buildMarkdownArchive", () => {
  it("画像を attachments/ に入れてリンクを相対パスにし、見つからない画像はリンクを残して返す", async () => {
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const fetchAttachment = vi.fn(async (key: string) => {
      if (key === MISSING) throw new ApiError(404, {}, "添付ファイルが見つかりません");
      return new Blob([image]);
    });
    const markdown = `![a](/api/attachments/${PRESENT})\n![b](/api/attachments/${MISSING})\n![a](/api/attachments/${PRESENT})`;

    const archive = await buildMarkdownArchive(markdown, fetchAttachment);

    expect(fetchAttachment).toHaveBeenCalledTimes(2);
    expect(archive.missing).toEqual([MISSING]);
    const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([`attachments/${PRESENT}`, "report.md"]);
    expect([...files[`attachments/${PRESENT}`]]).toEqual([...image]);
    expect(strFromU8(files["report.md"])).toBe(
      `![a](attachments/${PRESENT})\n![b](/api/attachments/${MISSING})\n![a](attachments/${PRESENT})`,
    );
  });

  it("見つからない以外の失敗は、書き出し全体の失敗にする", async () => {
    const fetchAttachment = vi.fn(async () => {
      throw new ApiError(500, {}, "ストレージを利用できません");
    });
    await expect(
      buildMarkdownArchive(`![](/api/attachments/${PRESENT})`, fetchAttachment),
    ).rejects.toThrow("ストレージを利用できません");
  });

  it("別のホストの URL や署名付きの URL の中の添付のパスは書き換えない", async () => {
    const fetchAttachment = vi.fn(async () => new Blob([new Uint8Array([1])]));
    const markdown = `![](/api/attachments/${PRESENT}) https://example.com/api/attachments/${PRESENT} /api/attachments/${PRESENT}?exp=1`;

    const archive = await buildMarkdownArchive(markdown, fetchAttachment);

    const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()));
    expect(strFromU8(files["report.md"])).toBe(
      `![](attachments/${PRESENT}) https://example.com/api/attachments/${PRESENT} /api/attachments/${PRESENT}?exp=1`,
    );
  });
});
