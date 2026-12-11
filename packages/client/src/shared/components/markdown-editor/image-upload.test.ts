import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderMarkdown } from "../../utils/markdown";
import { captionAltText, imageAlt } from "./image-file";
import { extractImageFiles, imageUploadTracking, insertImageUploads } from "./image-upload";

const png = (name = "shot.png", size = 3) =>
  new File([new Uint8Array(size)], name, { type: "image/png" });

let view: EditorView | null = null;
function createView(doc: string) {
  view = new EditorView({ doc, parent: document.body, extensions: [imageUploadTracking] });
  return view;
}
afterEach(() => {
  view?.destroy();
  view = null;
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("imageAlt", () => {
  it("拡張子を除き、Markdown を壊す角括弧を取り除く", () => {
    expect(imageAlt("login [1].png")).toBe("login 1");
    expect(imageAlt("no-ext")).toBe("no-ext");
  });

  it("エスケープ・コード・改行になる文字も取り除く", () => {
    expect(imageAlt("foo\\.png")).toBe("foo");
    expect(imageAlt("a`b.png")).toBe("ab");
    expect(imageAlt("line\nbreak\r.png")).toBe("linebreak");
  });
});

describe("captionAltText", () => {
  const captionOf = (markdown: string) => {
    const container = document.createElement("div");
    container.innerHTML = renderMarkdown(markdown);
    return container.querySelector("figcaption")?.textContent;
  };

  it("書式・リンク・文字参照になる文字も、入力したとおりにキャプションに表示する", () => {
    for (const caption of [
      "__init__.py の内容",
      "*注意*の ~a~",
      "&copy; と &lt;script&gt;",
      "C:\\Windows\\System32 の [設定](x) と `code`",
      "<b>太字</b>",
    ]) {
      expect(captionOf(`![${captionAltText(caption)}](/a.png)`)).toBe(caption);
    }
  });

  it("表のセルに挿入しても | で列が分かれない", () => {
    const container = document.createElement("div");
    container.innerHTML = renderMarkdown(
      `| 証跡 |\n| --- |\n| ![${captionAltText("A | B")}](/a.png) |`,
    );
    expect(container.querySelector("td img")?.getAttribute("alt")).toBe("A | B");
  });

  it("改行は空白にし、前後の空白を除く", () => {
    expect(captionAltText(" 1行目\n2行目 ")).toBe("1行目 2行目");
  });
});

describe("extractImageFiles", () => {
  it("画像ファイルだけを取り出す", () => {
    const txt = new File(["a"], "a.txt", { type: "text/plain" });
    const data = { files: [png(), txt] } as unknown as DataTransfer;
    expect(extractImageFiles(data).map((f) => f.name)).toEqual(["shot.png"]);
    expect(extractImageFiles(null)).toEqual([]);
  });
});

describe("insertImageUploads", () => {
  it("アップロード中はプレースホルダを置き、完了後に画像記法へ置き換える", async () => {
    const v = createView("ab");
    const upload = deferred<string>();
    const done = insertImageUploads(v, [png()], 1, {
      upload: () => upload.promise,
      onError: vi.fn(),
    });
    expect(v.state.doc.toString()).toMatch(/^a\n!\[アップロード中\(\d+\): shot\]\(\)\nb$/);

    upload.resolve("/api/attachments/x.png?exp=1&sig=s");
    await done;
    expect(v.state.doc.toString()).toBe("a\n![](/api/attachments/x.png?exp=1&sig=s)\nb");
  });

  it("アップロード中に前方を編集されても正しい位置を置き換える", async () => {
    const v = createView("");
    const upload = deferred<string>();
    const done = insertImageUploads(v, [png()], 0, {
      upload: () => upload.promise,
      onError: vi.fn(),
    });
    v.dispatch({ changes: { from: 0, insert: "前置き\n" } });
    upload.resolve("/u.png");
    await done;
    expect(v.state.doc.toString()).toBe("前置き\n![](/u.png)");
  });

  it("複数ファイルは行を分けて並べる", async () => {
    const v = createView("");
    await insertImageUploads(v, [png("a.png"), png("b.png")], 0, {
      upload: async (f) => `/${f.name}`,
      onError: vi.fn(),
    });
    expect(v.state.doc.toString()).toBe("![](/a.png)\n![](/b.png)");
  });

  it("キャプションを代替テキストにして挿入する", async () => {
    const v = createView("");
    await insertImageUploads(
      v,
      [png()],
      0,
      { upload: async () => "/a.png", onError: vi.fn() },
      "  ログイン画面  ",
    );
    expect(v.state.doc.toString()).toBe("![ログイン画面](/a.png)");
  });

  it("検証に通らないファイルは挿入せず理由を通知する", async () => {
    const v = createView("");
    const onError = vi.fn();
    const upload = vi.fn();
    await insertImageUploads(v, [new File([], "empty.png", { type: "image/png" })], 0, {
      upload,
      onError,
    });
    expect(upload).not.toHaveBeenCalled();
    expect(v.state.doc.toString()).toBe("");
    expect(onError).toHaveBeenCalledWith("empty.png: ファイルが空です");
  });

  it("失敗したらプレースホルダを消し、サーバーの理由を通知する", async () => {
    const v = createView("x");
    const onError = vi.fn();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await insertImageUploads(v, [png()], 1, {
      upload: async () => {
        throw new Error("ストレージを利用できません");
      },
      onError,
    });
    expect(v.state.doc.toString()).toBe("x");
    expect(onError).toHaveBeenCalledWith(
      "shot.png のアップロードに失敗しました: ストレージを利用できません",
    );
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  describe("失敗したときは挿入前の文面に戻す", () => {
    const failing = async () => {
      throw new Error("x");
    };
    const onError = vi.fn();

    it("行の途中に挿入した1枚が失敗したら前後の改行も消す", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const v = createView("abcd");
      await insertImageUploads(v, [png()], 2, { upload: failing, onError });
      expect(v.state.doc.toString()).toBe("abcd");
    });

    it("行の途中に挿入した複数枚がすべて失敗しても元に戻る", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const v = createView("abcd");
      await insertImageUploads(v, [png("a.png"), png("b.png")], 2, { upload: failing, onError });
      expect(v.state.doc.toString()).toBe("abcd");
    });

    it("一部だけ失敗したら成功した画像を残して区切りを整える", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const v = createView("x\ncd");
      await insertImageUploads(v, [png("a.png"), png("b.png")], 2, {
        upload: async (f) => {
          if (f.name === "a.png") throw new Error("x");
          return "/b.png";
        },
        onError,
      });
      expect(v.state.doc.toString()).toBe("x\n![](/b.png)\ncd");
    });

    it("プレースホルダを切り取って同じ場所へ戻した後に失敗しても壊れない", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const v = createView("前\n\n後");
      const upload = deferred<string>();
      const done = insertImageUploads(v, [png()], 2, { upload: () => upload.promise, onError });
      const text = v.state.doc.toString();
      const from = text.indexOf("![");
      const placeholder = text.slice(from, text.indexOf("()") + 2);
      v.dispatch({ changes: { from, to: from + placeholder.length } });
      v.dispatch({ changes: { from, insert: placeholder } });
      upload.reject(new Error("x"));
      await expect(done).resolves.toBeUndefined();
      expect(v.state.doc.toString()).toBe("前\n\n後");
      expect(onError).toHaveBeenCalledWith("shot.png のアップロードに失敗しました: x");
    });

    it("アップロード中にユーザーが間に書いた文字は消さない", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const v = createView("ab");
      const upload = deferred<string>();
      const done = insertImageUploads(v, [png()], 1, { upload: () => upload.promise, onError });
      const placeholderEnd = v.state.doc.toString().indexOf("()") + 2;
      v.dispatch({ changes: { from: placeholderEnd, insert: "メモ" } });
      upload.reject(new Error("x"));
      await done;
      expect(v.state.doc.toString()).toBe("a\nメモ\nb");
    });
  });
});
