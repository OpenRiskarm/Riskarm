import { findingRefMarkdown } from "@riskarm/shared";
import { describe, expect, it, vi } from "vitest";
import { getHighlighterSnapshot, renderMarkdown, renderStepMarkdown } from "./markdown";

describe("renderStepMarkdown", () => {
  it("手順は外側の <ol> が番号を振るので、先頭の手書き番号を入れ子リストにしない", () => {
    const html = renderStepMarkdown("1. ' OR 1=1 -- を送信");
    expect(html).not.toContain("<ol");
    expect(html).toContain("1. ' OR 1=1 -- を送信");
  });

  it("2行目以降のリストは Markdown のまま扱う", () => {
    expect(renderStepMarkdown("以下を実行\n\n1. a\n2. b")).toContain("<ol>");
  });
});

describe("renderMarkdown の失敗時", () => {
  it("原文をサニタイズして表示し、原因をログに残す", async () => {
    const { marked } = await import("marked");
    const parse = vi.spyOn(marked, "parse").mockImplementation(() => {
      throw new Error("broken");
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(renderMarkdown("<img src=x onerror=alert(1)>本文")).not.toContain("onerror");
      expect(consoleError).toHaveBeenCalledWith(
        "Markdown の描画に失敗しました",
        expect.objectContaining({ message: "broken" }),
      );
    } finally {
      parse.mockRestore();
      consoleError.mockRestore();
    }
  });
});

describe("renderMarkdown", () => {
  it("単一の改行を <br> として表示する（テキストエリア入力の見た目を保つ）", () => {
    expect(renderMarkdown("1行目\n2行目")).toContain("1行目<br>2行目");
  });

  it("空文字は空文字を返す", () => {
    expect(renderMarkdown("")).toBe("");
  });

  it("http フェンスをハイライトする", () => {
    const html = renderMarkdown("```http\nGET / HTTP/1.1\nHost: example.com\n```");
    expect(html).toContain('<span class="hljs-keyword">GET</span>');
  });
});

describe("画像のキャプション", () => {
  const parse = (markdown: string) => {
    const container = document.createElement("div");
    container.innerHTML = renderMarkdown(markdown);
    return container;
  };

  it("代替テキストを画像の下のキャプションにする", () => {
    const figure = parse("![ログイン画面](/a.png)").querySelector("figure");
    expect(figure?.querySelector("img")?.getAttribute("src")).toBe("/a.png");
    expect(figure?.querySelector("figcaption")?.textContent).toBe("ログイン画面");
  });

  it("代替テキストが空ならキャプションを付けない", () => {
    const container = parse("![](/a.png)");
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("figcaption")).toBeNull();
  });

  it("続けて書いた画像はそれぞれにキャプションを付ける", () => {
    const captions = Array.from(
      parse("![a](/a.png)\n![](/b.png)\n![c](/c.png)").querySelectorAll("figure"),
      (figure) => figure.querySelector("figcaption")?.textContent ?? null,
    );
    expect(captions).toEqual(["a", null, "c"]);
  });

  it("文章と続けて書いた画像の行は、前後の文章を段落に残して画像を分ける", () => {
    const container = parse("説明1\n説明2\n![a](/a.png)\n続き");
    expect(Array.from(container.children, (child) => child.tagName)).toEqual(["P", "FIGURE", "P"]);
    expect(container.children[0].innerHTML).toBe("説明1<br>説明2");
    expect(container.children[2].textContent?.trim()).toBe("続き");
    expect(container.querySelector("figcaption")?.textContent).toBe("a");
  });

  it("リンク付きの画像もリンクを残してキャプションを付ける", () => {
    const figure = parse("[![a](/a.png)](https://example.com/)").querySelector("figure");
    expect(figure?.querySelector("a img")?.getAttribute("src")).toBe("/a.png");
    expect(figure?.querySelector("figcaption")?.textContent).toBe("a");
    // 代替テキストがリンクの名前になる
    expect(figure?.querySelector("img")?.getAttribute("alt")).toBe("a");
  });

  it("画像に接する空の行は上下とも除き、&nbsp; の行と文章の間の空行は残す", () => {
    expect(parse("![a](/a.png)<br>").querySelector("p")).toBeNull();
    const container = parse("a<br><br>b<br><br>![x](/x.png)<br><br>c\n&nbsp;");
    const paragraphs = Array.from(container.querySelectorAll("p"), (p) => p.innerHTML);
    expect(paragraphs).toEqual(["a<br><br>b", "c<br>&nbsp;"]);
  });

  it("リストの項目の中の画像にもキャプションを付け、項目の文章と入れ子のリストは残す", () => {
    const container = parse(
      "1. ログインする\n![a](/a.png)\n2. 送信する\n   ![b](/b.png)\n   - 補足\n3. ![](/c.png)",
    );
    const items = container.querySelectorAll("ol > li");
    expect(
      Array.from(items, (item) => item.querySelector("figcaption")?.textContent ?? null),
    ).toEqual(["a", "b", null]);
    expect(items[0].firstChild?.textContent).toBe("ログインする");
    expect(items[0].querySelector("p")).toBeNull();
    expect(items[1].querySelector("figure + ul")?.textContent?.trim()).toBe("補足");
    expect(items[2].querySelector("figure img")?.getAttribute("src")).toBe("/c.png");
  });

  it("文章の途中の画像はキャプションを付けない", () => {
    const container = parse("前 ![a](/a.png) 後");
    expect(container.querySelector("p img")).not.toBeNull();
    expect(container.querySelector("figure")).toBeNull();
  });

  it("キャプションの HTML は文字として表示する", () => {
    const caption = parse("![<b>x</b>](/a.png)").querySelector("figcaption");
    expect(caption?.textContent).toBe("<b>x</b>");
    expect(caption?.querySelector("b")).toBeNull();
  });
});

describe("コードブロックの言語", () => {
  it("言語名の後ろの指定（js,linenos）を除いて言語を判定する", () => {
    expect(renderMarkdown("```js,linenos\nconst a = 1;\n```")).toContain("hljs-keyword");
    expect(getHighlighterSnapshot().loading).toBe(false);
  });

  // 全言語の読み込みは highlight.js の共有のインスタンスに言語を登録し、元に戻せないので、読み込みの前後を 1 件で確かめる
  it("共通の言語に無い言語は全言語を読み込んでから色付けし、全言語にも無い言語では読み込みを繰り返さない", async () => {
    const nginx = "```nginx\nserver { listen 80; }\n```";
    expect(renderMarkdown(nginx)).not.toContain("hljs-");
    expect(getHighlighterSnapshot().loading).toBe(true);

    await vi.waitFor(() => expect(getHighlighterSnapshot().loading).toBe(false));
    expect(renderMarkdown(nginx)).toContain("hljs-");

    const { version } = getHighlighterSnapshot();
    expect(renderMarkdown("```unknown-lang\nplain\n```")).not.toContain("hljs-");
    expect(getHighlighterSnapshot()).toMatchObject({ loading: false, version });
  });
});

describe("Markdown の見出しの繰り下げ", () => {
  const headings = (html: string) =>
    Array.from(
      new DOMParser().parseFromString(html, "text/html").querySelectorAll("h1,h2,h3,h4,h5,h6"),
    ).map((heading) => [heading.tagName, heading.getAttribute("data-markdown-heading")]);

  it("`#` を置かれた場所のレベルにし、下の見出しも同じだけ下げ、元のレベルを残す", () => {
    expect(headings(renderMarkdown("# 大\n\n## 中\n\n### 小", 3))).toEqual([
      ["H3", "1"],
      ["H4", "2"],
      ["H5", "3"],
    ]);
  });

  it("h6 で止める", () => {
    expect(headings(renderMarkdown("## 中\n\n#### 下\n\n###### 最下", 5))).toEqual([
      ["H6", "2"],
      ["H6", "4"],
      ["H6", "6"],
    ]);
  });

  it("再現手順の描画でも同じだけ下げる", () => {
    expect(headings(renderStepMarkdown("# 手順", 4))).toEqual([["H4", "1"]]);
  });
});

describe("Finding の参照", () => {
  const resolve = (id: number) =>
    id === 2 ? { href: "/findings/2", text: "今の<題>" } : undefined;

  it("解決できる参照は、解決した URL と文字のリンクにする", () => {
    const doc = new DOMParser().parseFromString(
      renderMarkdown("詳細は [旧題](finding:2) を参照", 1, resolve),
      "text/html",
    );
    const link = doc.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/findings/2");
    expect(link?.textContent).toBe("今の<題>");
    expect(link?.hasAttribute("data-finding-ref")).toBe(true);
  });

  it("解決できない参照と、解決の手段が無いときは、ラベルの文字だけにする", () => {
    expect(renderMarkdown("[消えた**題**](finding:9)", 1, resolve).trim()).toBe(
      "<p>消えた<strong>題</strong></p>",
    );
    expect(renderStepMarkdown("[旧題](finding:2)").trim()).toBe("<p>旧題</p>");
  });

  it("本文に直接書いた HTML のリンクは参照にしない", () => {
    const html = renderMarkdown('<a href="finding:2">直接</a>', 1, resolve);
    expect(html).toContain("直接");
    expect(html).not.toContain("href");
  });

  it("コードの中の参照は書いたまま残す", () => {
    expect(renderMarkdown("`[旧題](finding:2)`", 1, resolve).trim()).toBe(
      "<p><code>[旧題](finding:2)</code></p>",
    );
  });

  it("挿入した参照のラベルは、タイトルに HTML の記号があっても後ろの本文を消さない", () => {
    const markdown = `前 ${findingRefMarkdown(9, "<script> と __proto__")} 後\n\n次の段落`;
    expect(renderMarkdown(markdown, 1, resolve).trim()).toBe(
      "<p>前 &lt;script&gt; と __proto__ 後</p>\n<p>次の段落</p>",
    );
  });

  it("角括弧と丸括弧が並ぶタイトルで挿入した参照も、リンクとして解決する", () => {
    expect(renderMarkdown(findingRefMarkdown(2, "[重要](仮) XSS"), 1, resolve)).toContain(
      'href="/findings/2"',
    );
  });

  it("再現手順の描画でも解決する", () => {
    expect(renderStepMarkdown("[旧題](finding:2)", 1, resolve)).toContain('href="/findings/2"');
  });
});
