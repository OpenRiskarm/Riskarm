import { describe, expect, it } from "vitest";
import { groupByDomainMatch } from "./group-by-domain-match";

const item = (id: number, label: string, category: string, attributeIds: number[] = []) => ({
  id,
  label,
  category,
  attributeIds,
});

const ITEMS = [
  item(1, "SQL インジェクション", "入力値の検証"),
  item(2, "プロンプトインジェクション", "LLM 連携", [5]),
  item(3, "XSS", "入力値の検証"),
  item(4, "Cognito の設定", "認証", [1]),
  item(5, "雑多な確認", ""),
  { ...item(6, "CSRF", "セッション"), detail: "POST, PUT" },
];

const ids = (groups: { category: string; items: { id: number }[] }[]) =>
  groups.map((group) => [group.category, group.items.map((i) => i.id)]);

describe("groupByDomainMatch", () => {
  it("ドメインに該当するものと該当しないものに分け、分類は入力の順、空の分類は未分類にする", () => {
    const result = groupByDomainMatch(ITEMS, [5]);
    expect(ids(result.matched)).toEqual([
      ["入力値の検証", [1, 3]],
      ["LLM 連携", [2]],
      ["未分類", [5]],
      ["セッション", [6]],
    ]);
    expect(ids(result.unmatched)).toEqual([["認証", [4]]]);
  });

  it("検索語は題名・分類・補足（対象メソッド）に大文字小文字を区別せず一致させ、空の分類は除く", () => {
    expect(ids(groupByDomainMatch(ITEMS, [], "put").matched)).toEqual([["セッション", [6]]]);
    expect(ids(groupByDomainMatch(ITEMS, [], "llm").matched)).toEqual([]);
    expect(ids(groupByDomainMatch(ITEMS, [], "llm").unmatched)).toEqual([["LLM 連携", [2]]]);
    expect(ids(groupByDomainMatch(ITEMS, [], " xss ").matched)).toEqual([["入力値の検証", [3]]]);
  });

  it("分類の順を渡すとその順に並べ、順に無い分類は後ろに入力の順で置く", () => {
    const result = groupByDomainMatch(ITEMS, [1, 5], "", ["認証", "LLM 連携"]);
    expect(result.matched.map((group) => group.category)).toEqual([
      "認証",
      "LLM 連携",
      "入力値の検証",
      "未分類",
      "セッション",
    ]);
  });
});
