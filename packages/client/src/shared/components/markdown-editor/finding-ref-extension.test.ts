import {
  type Completion,
  CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "../toast";
import {
  findingRefCompletion,
  findingRefCompletionSource,
  insertFindingRef,
} from "./finding-ref-extension";

vi.mock("../toast", () => ({ toast: { info: vi.fn() } }));

const OPTIONS = [
  { id: 4, title: "編集中", notFound: false },
  { id: 5, title: "t]x", notFound: true },
];

let view: EditorView | null = null;
afterEach(() => {
  view?.destroy();
  view = null;
});

/** 文書の | の位置を入力位置にしたビュー */
function createView(docWithCursor: string, extensions: Extension[] = []) {
  const pos = docWithCursor.indexOf("|");
  view = new EditorView({
    state: EditorState.create({
      doc: docWithCursor.replace("|", ""),
      selection: { anchor: pos },
      extensions: [markdown({ base: markdownLanguage }), ...extensions],
    }),
    parent: document.body,
  });
  return view;
}

async function complete(
  target: EditorView,
  loadOptions = () => Promise.resolve(OPTIONS),
): Promise<CompletionResult | null> {
  const source = findingRefCompletionSource(loadOptions, 4);
  return source(new CompletionContext(target.state, target.state.selection.main.head, false));
}

const contextAt = (target: EditorView, explicit = false) =>
  new CompletionContext(target.state, target.state.selection.main.head, explicit, target);

function apply(target: EditorView, result: CompletionResult, option: Completion) {
  const to = target.state.selection.main.head;
  (option.apply as (v: EditorView, c: Completion, from: number, to: number) => void)(
    target,
    option,
    result.from,
    to,
  );
}

describe("Finding の参照の候補", () => {
  it("[[ の後ろから候補を出し、編集中の Finding を除く", async () => {
    const result = await complete(createView("前 [[t|]]"));
    expect(result?.from).toBe("前 [[".length);
    expect(result?.options.map((option) => [option.label, option.detail])).toEqual([
      ["t]x", "未検出"],
    ]);
  });

  it("選ぶと検索語と自動で入った ]] を、タイトルをエスケープした参照に置き換える", async () => {
    const target = createView("前 [[t|]] 後");
    const result = (await complete(target)) as CompletionResult;
    apply(target, result, result.options[0]);
    expect(target.state.doc.toString()).toBe("前 [t\\]x](finding:5) 後");
  });

  it("同じタイトルの Finding は ID で見分けられるようにする", async () => {
    const result = await complete(createView("[[|"), () =>
      Promise.resolve([
        { id: 6, title: "XSS", notFound: false },
        { id: 7, title: "XSS", notFound: true },
      ]),
    );
    expect(result?.options.map((option) => option.detail)).toEqual(["#6", "未検出 #7"]);
  });

  it("コードの中と、画像やエスケープになる位置では候補を出さない", async () => {
    expect(await complete(createView("```\n[[t|\n```"))).toBeNull();
    expect(await complete(createView("`[[t|`"))).toBeNull();
    expect(await complete(createView("    [[t|"))).toBeNull();
    expect(await complete(createView("a![[t|"))).toBeNull();
    expect(await complete(createView("a\\[[t|"))).toBeNull();
    expect(await complete(createView("`a`[[t|"))).not.toBeNull();
  });

  it("読み込めなければ記録し、同じ [[ の入力を続けるあいだは読み直さず、ツールバーの操作では読み直す", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const loadOptions = vi.fn(() => Promise.reject(new Error("down")));
    let loaded = false;
    const source = findingRefCompletionSource(loadOptions, 4, () => loaded);
    const target = createView("a [[t|", [findingRefCompletion(loadOptions, 4)]);
    expect(await source(contextAt(target))).toBeNull();
    expect(consoleError).toHaveBeenCalledWith("参照の候補を取得できません", expect.any(Error));
    // 後ろへの入力と前への挿入では同じ [[ のまま
    target.dispatch({ changes: { from: 5, insert: "x" }, selection: { anchor: 6 } });
    target.dispatch({ changes: { from: 0, insert: "前" }, selection: { anchor: 7 } });
    expect(await source(contextAt(target))).toBeNull();
    expect(loadOptions).toHaveBeenCalledTimes(1);
    await source(contextAt(target, true));
    expect(loadOptions).toHaveBeenCalledTimes(2);
    // 画面の再試行などで候補を読めていれば、同じ [[ でも読み直す
    loaded = true;
    await source(contextAt(target));
    expect(loadOptions).toHaveBeenCalledTimes(3);
    loaded = false;
    // 消して同じ位置に打ち直した [[ は新しい [[ として読み直す
    target.dispatch({ changes: { from: 3, to: 7, insert: "[[t" }, selection: { anchor: 6 } });
    await source(contextAt(target));
    expect(loadOptions).toHaveBeenCalledTimes(4);
  });

  it("読み込みのあいだに前の文字が変わっても、入力中の [[ に失敗を記録する", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let reject: (error: Error) => void = () => {};
    const loadOptions = vi.fn(
      () =>
        new Promise<never>((_, onReject) => {
          reject = onReject;
        }),
    );
    const source = findingRefCompletionSource(loadOptions, 4);
    const target = createView("abc [[t|", [findingRefCompletion(loadOptions, 4)]);
    const pending = source(contextAt(target));
    target.dispatch({ changes: { from: 0, insert: "0123456789" } });
    reject(new Error("down"));
    expect(await pending).toBeNull();
    expect(await source(contextAt(target))).toBeNull();
    expect(loadOptions).toHaveBeenCalledTimes(1);
  });

  it("ツールバーの操作は、選択した文字を検索語にして前に [[ を置く", () => {
    const target = createView("前 |XSS 後");
    target.dispatch({ selection: { anchor: 2, head: 5 } });
    vi.spyOn(target, "focus").mockImplementation(() => {});
    insertFindingRef(target);
    expect(target.state.doc.toString()).toBe("前 [[XSS 後");
    expect(target.state.selection.main.head).toBe("前 [[XSS".length);
  });

  it("! の直後では空白を挟み、コードの中には挿入せずに知らせる", () => {
    const target = createView("注意!|");
    vi.spyOn(target, "focus").mockImplementation(() => {});
    insertFindingRef(target);
    expect(target.state.doc.toString()).toBe("注意! [[");
    const code = createView("`a|b`");
    vi.spyOn(code, "focus").mockImplementation(() => {});
    insertFindingRef(code);
    expect(code.state.doc.toString()).toBe("`ab`");
    expect(toast.info).toHaveBeenCalledWith("コードの中には参照を挿入できません");
    // 挿入するとコードの中に入る位置（閉じのフェンスの後ろ）も同じ
    vi.mocked(toast.info).mockClear();
    const fenceEnd = createView("```\nabc\n```|\n\n本文");
    vi.spyOn(fenceEnd, "focus").mockImplementation(() => {});
    insertFindingRef(fenceEnd);
    expect(fenceEnd.state.doc.toString()).toBe("```\nabc\n```\n\n本文");
    expect(toast.info).toHaveBeenCalledTimes(1);
    const afterCode = createView("`a`|");
    vi.spyOn(afterCode, "focus").mockImplementation(() => {});
    insertFindingRef(afterCode);
    expect(afterCode.state.doc.toString()).toBe("`a`[[");
  });

  it("複数の選択は、メインの選択だけに [[ を置く", () => {
    const target = createView("|aa bb", [EditorState.allowMultipleSelections.of(true)]);
    target.dispatch({
      selection: EditorSelection.create(
        [EditorSelection.range(0, 2), EditorSelection.range(3, 5)],
        1,
      ),
    });
    vi.spyOn(target, "focus").mockImplementation(() => {});
    insertFindingRef(target);
    expect(target.state.doc.toString()).toBe("aa [[bb");
    expect(target.state.selection.ranges).toHaveLength(1);
  });

  it("改行を含む選択は検索語にせず、選択の後ろに [[ を置く", () => {
    const target = createView("|a\nb");
    target.dispatch({ selection: { anchor: 0, head: 3 } });
    vi.spyOn(target, "focus").mockImplementation(() => {});
    insertFindingRef(target);
    expect(target.state.doc.toString()).toBe("a\nb[[");
    expect(target.state.selection.main.head).toBe(5);
  });
});
