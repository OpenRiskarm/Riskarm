import { describe, expect, it } from "vitest";
import { parseRecordFile, type RecordFile, serializeRecordFile } from "./format";

const roundTrip = (file: RecordFile) => parseRecordFile(serializeRecordFile(file));

describe("同期先のファイルの形式", () => {
  it("frontmatter と、区切りの行で分けた本文にする", () => {
    const text = serializeRecordFile({
      meta: { id: 12, title: "XSS", reviewerUserId: null, testItemIds: [3, 4] },
      body: { description: "説明\n2 行目", reproductionSteps: ["手順 1", "手順 2"] },
    });

    expect(text).toBe(
      [
        "---",
        "id: 12",
        "title: XSS",
        "reviewerUserId: null",
        "testItemIds:",
        "  - 3",
        "  - 4",
        "---",
        "<!-- riskarm:description -->",
        "説明",
        "2 行目",
        "<!-- riskarm:reproductionSteps -->",
        "手順 1",
        "<!-- riskarm:reproductionSteps -->",
        "手順 2",
        "",
      ].join("\n"),
    );
  });

  it.each([
    ["空の値", ""],
    ["末尾の改行", "a\n"],
    ["末尾の複数の改行", "a\n\n\n"],
    ["先頭の改行", "\na"],
    ["CRLF", "a\r\nb\r\n"],
    ["本文中の ---", "a\n---\nb"],
    ["先頭の ---", "---\na"],
    ["区切りと同じ行", "a\n<!-- riskarm:description -->\nb"],
    ["区切りに似た行", "a\n <!-- riskarm:description -->\n<!-- riskarm:x -->b"],
    ["YAML で意味を持つ文字", "key: [value] # ' \" | > - 1"],
    ["空白だけの行", " \n"],
    ["空白だけの行を挟む", "a\n  \nb\n\t\n"],
    ["空白だけ", "  "],
    ["数や真偽に見える文字列", "123"],
    ["null に見える文字列", "null"],
    ["日付に見える文字列", "2026-10-01"],
    ["前後の空白", "  a  "],
    ["行の区切りの文字", "a\u2028b\u2029c\u0085d"],
  ])("本文の値をそのまま往復する: %s", (_, value) => {
    const file = {
      meta: { title: value },
      body: { description: value, reproductionSteps: [value, "", value] },
    };
    // 区切りと同じ形の行を含む値は frontmatter に移るので、項目としてまとめて比べる
    const { meta, body } = roundTrip(file);
    expect({ ...meta, ...body }).toEqual({ ...file.meta, ...file.body });
  });

  it("区切りと同じ形の行を含む値は frontmatter に書く", () => {
    const value = "a\n<!-- riskarm:description -->\nb";
    expect(roundTrip({ meta: {}, body: { description: value, solutions: "対策" } })).toEqual({
      meta: { description: value },
      body: { solutions: "対策" },
    });
  });

  it("空の一覧と、値の種類を保った frontmatter を往復する", () => {
    const file = {
      meta: { id: 1, flag: false, none: null, list: [], nested: [{ a: 1, b: "x" }], text: "1" },
      body: { reproductionSteps: [] },
    };
    // 区切りの無い一覧は本文に現れないので、読み取る側が既定値（空）を与える
    expect(roundTrip(file)).toEqual({ meta: file.meta, body: {} });
  });

  it("編集で最後の改行が無くなっても、最後の値を読める", () => {
    expect(parseRecordFile("---\nid: 1\n---\n<!-- riskarm:description -->\n説明").body).toEqual({
      description: "説明",
    });
  });

  it.each([
    ["frontmatter が無い", "id: 1\n"],
    ["frontmatter が閉じていない", "---\nid: 1\n"],
    ["frontmatter が対応表でない", "---\n- 1\n---\n"],
    ["YAML として読めない", "---\nid: [1\n---\n"],
    ["区切りの前に本文がある", "---\nid: 1\n---\n本文\n<!-- riskarm:description -->\n説明\n"],
  ])("読めないファイルは理由を示して失敗する: %s", (_, text) => {
    expect(() => parseRecordFile(text)).toThrow(/frontmatter|区切り/);
  });
});
