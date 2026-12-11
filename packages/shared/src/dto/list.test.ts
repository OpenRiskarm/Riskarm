import { describe, expect, it } from "vitest";
import { listQuerySchema } from "./list";

const schema = listQuerySchema(["name", "createdAt"]);

describe("listQuerySchema", () => {
  it("省略時は1ページ目・50件・先頭のソートキー・昇順", () => {
    expect(schema.parse({})).toEqual({ page: 1, pageSize: 50, sort: "name", order: "asc" });
  });

  it("クエリ文字列の数値を受け付け、空の q は未指定として扱う", () => {
    expect(schema.parse({ page: "3", pageSize: "100", order: "desc", q: "  " })).toEqual({
      page: 3,
      pageSize: 100,
      sort: "name",
      order: "desc",
    });
  });

  it.each([{ page: "0" }, { pageSize: "30" }, { sort: "password" }, { order: "up" }])(
    "範囲外の値 %o を拒否する",
    (input) => {
      expect(schema.safeParse(input).success).toBe(false);
    },
  );
});
