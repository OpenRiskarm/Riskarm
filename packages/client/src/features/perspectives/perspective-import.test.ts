import { describe, expect, it } from "vitest";
import type { ParsedRows } from "../../shared/components/import-wizard/types";
import {
  perspectiveTransferFormat,
  type TransferDraft,
  toTransferFile,
  transferRowKeys,
  validateTransferDraft,
} from "./perspective-import";

const parse = async (file: unknown) =>
  (await perspectiveTransferFormat.parse(JSON.stringify(file))) as ParsedRows<TransferDraft>;

describe("perspectiveTransferFormat", () => {
  it("テンプレートと診断観点を1つの行の並びにする", async () => {
    const { rows } = await parse({
      version: 1,
      templates: [{ title: "XSS", severity: "高" }],
      perspectives: [{ title: "反射型 XSS", category: "入力値検証", defaultTemplate: "XSS" }],
    });
    expect(rows.map((row) => [row.kind, row.title, row.category, row.defaultTemplate])).toEqual([
      ["template", "XSS", "", ""],
      ["perspective", "反射型 XSS", "入力値検証", "XSS"],
    ]);
  });

  it("対象の無い診断観点だけをエンドポイント対象として表示する", async () => {
    const { rows } = await parse({
      version: 1,
      templates: [],
      perspectives: [{ title: "a" }, { title: "b", target: null }, { title: "c", target: 1 }],
    });
    expect(rows.map((row) => row.target)).toEqual(["ENDPOINT", "", ""]);
  });

  it("エクスポートしたファイルの形でなければ理由付きで失敗する", async () => {
    await expect(perspectiveTransferFormat.parse("{")).rejects.toThrow("JSON");
    await expect(parse({ version: 2, templates: [], perspectives: [] })).rejects.toThrow("version");
    await expect(parse({ version: 1, templates: {} })).rejects.toThrow("templates");
  });
});

describe("validateTransferDraft", () => {
  it("直したタイトルで検証し、種類ごとに重複のキーを分ける", async () => {
    const [template, perspective] = (
      await parse({ version: 1, templates: [{ title: "X" }], perspectives: [{ title: "X" }] })
    ).rows;
    const result = validateTransferDraft({ ...template, title: " XSS " });
    if (!("value" in result)) throw new Error("検証に失敗しました");
    expect(result.value.item.title).toBe("XSS");
    expect(transferRowKeys(result.value)).toEqual(["template:XSS"]);

    const other = validateTransferDraft(perspective);
    if (!("value" in other)) throw new Error("検証に失敗しました");
    const flow = validateTransferDraft({ ...perspective, raw: { title: "X", target: "FLOW" } });
    if (!("value" in flow)) throw new Error("検証に失敗しました");
    // 対象が違えば同じタイトルでも別の診断観点にする
    expect(transferRowKeys(other.value)).not.toEqual(transferRowKeys(flow.value));
    expect(transferRowKeys(other.value)).toEqual(["perspective:ENDPOINT:X"]);
  });

  it("表に列の無い項目のエラーは、項目名を付けて行のエラーにする", async () => {
    const [draft] = (
      await parse({ version: 1, templates: [{ title: "", severity: "?" }], perspectives: [] })
    ).rows;
    const result = validateTransferDraft(draft);
    if (!("errors" in result)) throw new Error("検証に成功しました");
    expect(result.errors.title).toBeDefined();
    expect(result.errors._row).toMatch(/^severity: /);
  });

  it("タイトルが文字列でなければ型の誤りとして示す", async () => {
    const [draft] = (await parse({ version: 1, templates: [{ title: 1 }], perspectives: [] })).rows;
    const result = validateTransferDraft(draft);
    if (!("errors" in result)) throw new Error("検証に成功しました");
    expect(result.errors.title).not.toBe("タイトルを入力してください");
  });
});

describe("toTransferFile", () => {
  it("選んだ行を種類ごとにファイルの形へ戻す", async () => {
    const { rows } = await parse({
      version: 1,
      templates: [{ title: "XSS" }],
      perspectives: [{ title: "反射型 XSS", defaultTemplate: null }],
    });
    const values = rows.flatMap((row) => {
      const result = validateTransferDraft(row);
      return "value" in result ? [result.value] : [];
    });
    const file = toTransferFile(values);
    expect(file.version).toBe(1);
    expect(file.templates.map((t) => t.title)).toEqual(["XSS"]);
    expect(file.perspectives).toEqual([
      expect.objectContaining({ title: "反射型 XSS", defaultTemplate: null }),
    ]);
  });
});
