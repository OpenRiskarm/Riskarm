import { describe, expect, it } from "vitest";
import { changedParts } from "./text-diff";

const texts = (before: string, after: string) =>
  changedParts(before, after).map((part) => part.text);

describe("changedParts", () => {
  it("画面で強調する範囲を、その行の番号とともに読み上げの文にする", () => {
    expect(texts("Check the login form.\n2", "Check the signup form.\n2")).toEqual([
      "変更後の 1 行目: 「login」を「signup」に変更",
    ]);
    expect(texts("認証の確認。次の文。", "認可の確認。次の文。")).toEqual([
      "変更後の 1 行目: 「認証の確認」を「認可の確認」に変更",
    ]);
  });

  it("追加・削除した行は、その行の番号で示す", () => {
    expect(texts("1 行目\n消す行\n3 行目", "1 行目\n3 行目")).toEqual([
      "変更前の 2 行目: 「消す行（改行）」を削除",
    ]);
    expect(texts("1 行目", "1 行目\n加えた行")).toEqual(["変更後の 2 行目: 「加えた行」を追加"]);
    expect(texts("1 行目\n消す行", "1 行目")).toEqual(["変更前の 2 行目: 「消す行」を削除"]);
  });

  it("大きく書き換えた文章は、画面の強調と同じく 1 か所の変更として読み上げる", () => {
    let seed = 1;
    const words = (count: number) =>
      Array.from({ length: count }, () => {
        seed = (seed * 48271) % 2147483647;
        return seed.toString(36);
      }).join(" ");

    expect(changedParts(words(800), words(800))).toHaveLength(1);
  });

  it("改行は CodeMirror と同じく CRLF も 1 つの改行として扱う", () => {
    expect(texts("1 行目\r\n2 行目", "1 行目\n2 行目")).toEqual([]);
  });
});
