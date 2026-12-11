import { EditorSelection, EditorState, type StateCommand } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { insertBlock, insertLink, insertText, toggleLinePrefix, wrapSelection } from "./commands";

/**
 * `|` をカーソル、`[` `]` を選択範囲として状態を作り、コマンド実行後の表現を返す。
 * `|` を含む場合は角括弧を文字として扱う（タスクリストの `[ ]` を書けるように）。
 */
function run(command: StateCommand, marked: string): string {
  const cursorMode = marked.includes("|");
  const anchor = cursorMode ? marked.indexOf("|") : marked.indexOf("[");
  const head = cursorMode ? anchor : marked.indexOf("]") - 1;
  const doc = cursorMode ? marked.replace("|", "") : marked.replace(/[[\]]/g, "");
  let state = EditorState.create({ doc, selection: EditorSelection.range(anchor, head) });
  const handled = command({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  expect(handled).toBe(true);
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return from === to
    ? `${text.slice(0, from)}|${text.slice(from)}`
    : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`;
}

describe("wrapSelection", () => {
  it("選択範囲をマーカーで囲み、中身を選択したままにする", () => {
    expect(run(wrapSelection("**"), "a [bc] d")).toBe("a **[bc]** d");
  });

  it("カーソルだけなら空のマーカーを入れて間にカーソルを置く", () => {
    expect(run(wrapSelection("`"), "a |b")).toBe("a `|`b");
  });

  it("既に囲まれていれば外す", () => {
    expect(run(wrapSelection("**"), "a **[bc]** d")).toBe("a [bc] d");
  });

  it("太字の中で斜体を付け外ししても太字を壊さない", () => {
    expect(run(wrapSelection("*"), "**[x]**")).toBe("***[x]***");
    expect(run(wrapSelection("*"), "***[x]***")).toBe("**[x]**");
    expect(run(wrapSelection("**"), "***[x]***")).toBe("*[x]*");
  });

  it("マーカーごと選択していても外す", () => {
    expect(run(wrapSelection("**"), "a [**bc**] d")).toBe("a [bc] d");
    expect(run(wrapSelection("*"), "[*x*]")).toBe("[x]");
    // 太字ごと選んで斜体にするときは外側に付ける
    expect(run(wrapSelection("*"), "[**x**]")).toBe("*[**x**]*");
  });
});

describe("toggleLinePrefix", () => {
  it("選択した各行に接頭辞を付ける", () => {
    expect(run(toggleLinePrefix("- "), "[x\ny]")).toBe("- [x\n- y]");
  });

  it("全行に付いていれば外す", () => {
    expect(run(toggleLinePrefix("> "), "> [x\n> y]")).toBe("[x\ny]");
  });

  it("番号付きリストは連番を振り、外すときは番号を問わない", () => {
    expect(run(toggleLinePrefix("1. "), "[a\nb]")).toBe("1. [a\n2. b]");
    expect(run(toggleLinePrefix("1. "), "1. [a\n2. b]")).toBe("[a\nb]");
  });

  it("カーソル行だけに作用する", () => {
    expect(run(toggleLinePrefix("## "), "a\nb|c")).toBe("a\n## b|c");
  });

  it("行頭のカーソルは接頭辞の後ろへ動かす（空行で押してすぐ書ける）", () => {
    expect(run(toggleLinePrefix("- "), "|")).toBe("- |");
    expect(run(toggleLinePrefix("> "), "a\n|b")).toBe("a\n> |b");
  });

  it("次の行頭で終わる選択（行全体の選択）はその次の行を含めない", () => {
    expect(run(toggleLinePrefix("- "), "[a\n]b")).toBe("- [a\n]b");
  });

  it("別種の接頭辞は重ねずに置き換える", () => {
    expect(run(toggleLinePrefix("- "), "- [ ] |task")).toBe("- |task");
    expect(run(toggleLinePrefix("- [ ] "), "- |item")).toBe("- [ ] |item");
    expect(run(toggleLinePrefix("- "), "1. |a")).toBe("- |a");
    expect(run(toggleLinePrefix("## "), "# |T")).toBe("## |T");
  });

  it("タスクリストの完了済み項目も外せる", () => {
    expect(run(toggleLinePrefix("- [ ] "), "- [x] |done")).toBe("|done");
  });

  it("字下げを保ち、複数行の空行には付けない", () => {
    expect(run(toggleLinePrefix("- "), "  |item")).toBe("  - |item");
    expect(run(toggleLinePrefix("1. "), "[a\n\nb]")).toBe("1. [a\n\n2. b]");
  });
});

describe("insertBlock", () => {
  it("行の途中なら前後に空行を入れて独立したブロックにする", () => {
    expect(run(insertBlock("```\n", "\n```"), "ab|cd")).toBe("ab\n\n```\n|\n```\n\ncd");
  });

  it("選択範囲をブロックの中身にする", () => {
    expect(run(insertBlock("```\n", "\n```"), "[x]")).toBe("```\n[x]\n```");
  });
});

describe("insertText", () => {
  it("選択範囲はスニペットで置き換え、フェンスの後ろに文字を繋げない", () => {
    expect(run(insertText("```http\nGET / HTTP/1.1\n```"), "[foo]")).toBe(
      "```http\nGET / HTTP/1.1\n```|",
    );
  });

  it("行の途中なら空行で区切り、カーソルはスニペットの直後に置く", () => {
    expect(run(insertText("> 注記"), "ab|cd")).toBe("ab\n\n> 注記|\n\ncd");
  });
});

describe("insertLink", () => {
  it("選択文字列をリンクテキストにして URL 部分を選択する", () => {
    expect(run(insertLink, "see [docs]")).toBe("see [docs]([https://])");
  });

  it("何も選択していなければテキスト部分を選択する", () => {
    expect(run(insertLink, "|")).toBe("[[リンクテキスト]](https://)");
  });
});
