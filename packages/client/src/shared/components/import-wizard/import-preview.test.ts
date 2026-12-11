import { describe, expect, it } from "vitest";
import { z } from "zod";
import { classifyRows, fromZodResult, sortPreviewIds } from "./import-preview";

const schema = z.object({ name: z.string().min(1, "名前を入力してください") });
const validate = (draft: { name: string }) => fromZodResult(schema.safeParse(draft));
const keys = (value: { name: string }) => [value.name.toLowerCase()];

describe("classifyRows", () => {
  it("既存と重なる行・前の行と重なる行・エラーの行を分け、エラーの行は重複の判定に加えない", () => {
    const rows = classifyRows(
      [{ name: "a" }, { name: "" }, { name: "B" }, { name: "b" }, { name: "A" }, { name: "c" }],
      validate,
      keys,
      new Set(["c"]),
    );
    expect(rows.map((row) => row.status)).toEqual([
      "new",
      "error",
      "new",
      "duplicateInFile",
      "duplicateInFile",
      "existing",
    ]);
    expect(rows[1].errors).toEqual({ name: "名前を入力してください" });
    expect(rows[0].value).toEqual({ name: "a" });
  });
});

describe("fromZodResult", () => {
  it("項目ごとに最初のエラーを残し、項目に結び付かないエラーは行のエラーにする", () => {
    const result = z
      .object({ a: z.string().min(2, "短い").max(0, "長い") })
      .refine(() => false, "行全体")
      .safeParse({ a: "x" });
    expect(fromZodResult(result)).toEqual({ errors: { a: "短い", _row: "行全体" } });
  });
});

describe("sortPreviewIds", () => {
  const rows = ["/b10", "", "/b9", "/A"].map((path, index) => ({
    id: String(index),
    draft: { path, method: ["POST", "GET", "PATCH", "get"][index] as string },
    status: "new" as const,
    errors: {},
  }));

  it("数字を数として、大文字小文字を区別せずに並べ、空の値は向きに関わらず末尾にする", () => {
    expect(sortPreviewIds(rows, "path", "asc")).toEqual(["3", "2", "0", "1"]);
    expect(sortPreviewIds(rows, "path", "desc")).toEqual(["0", "2", "3", "1"]);
  });

  it("順序を渡した列はその順に並べ、順序に無い値は後ろに置く", () => {
    expect(sortPreviewIds(rows, "method", "asc", ["GET", "POST"])).toEqual(["1", "3", "0", "2"]);
  });
});
