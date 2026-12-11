import { describe, expect, it } from "vitest";
import { parseDelimitedText, parseSurveyItems, resolveDomainHeader } from "./csv-parser";

const fields = (text: string) => parseDelimitedText(text).map((record) => record.fields);

describe("parseDelimitedText", () => {
  it("クォート内のカンマ・改行・二重引用符を読み、行番号は元の開始行にする", () => {
    const records = parseDelimitedText(`name,description
"quoted,domain.com","Line 1
Line 2 with ""quotes"""
next.example,x`);
    expect(records).toEqual([
      { rowNumber: 1, fields: ["name", "description"] },
      { rowNumber: 2, fields: ["quoted,domain.com", 'Line 1\nLine 2 with "quotes"'] },
      { rowNumber: 4, fields: ["next.example", "x"] },
    ]);
  });

  it("BOM・CRLF・空行を扱う", () => {
    expect(fields("﻿name,url\r\n\r\nexample.com,https://example.com\r\n")).toEqual([
      ["name", "url"],
      ["example.com", "https://example.com"],
    ]);
  });

  it("見出しの行にタブがあれば TSV、値の中のタブだけでは TSV にしない", () => {
    expect(fields("name\turl\na,b\tc\n")).toEqual([
      ["name", "url"],
      ["a,b", "c"],
    ]);
    expect(fields('name,description\na,"x\ty"')).toEqual([
      ["name", "description"],
      ["a", "x\ty"],
    ]);
  });

  it("フィールドの途中の二重引用符は文字として扱う", () => {
    expect(fields('name\tnote\nmon\t5" display\n')).toEqual([
      ["name", "note"],
      ["mon", '5" display'],
    ]);
    expect(fields('a,b\nx,y"z')).toEqual([
      ["a", "b"],
      ["x", 'y"z'],
    ]);
  });

  it("クォートが閉じられていなければ行番号付きで失敗する", () => {
    expect(() => parseDelimitedText('name\n"unclosed')).toThrow(
      "行 2: クォートが閉じられていません",
    );
  });
});

describe("resolveDomainHeader", () => {
  it.each([
    ["domain_name", "name"],
    ["Start-Date", "startDate"],
    ["survey items", "surveyItems"],
    ["開始日", "startDate"],
    ["診断実施項目", "surveyItems"],
    ["検査実施項目", "surveyItems"],
    ["担当者", null],
  ])("%s → %s", (header, field) => {
    expect(resolveDomainHeader(header)).toBe(field);
  });
});

describe("parseSurveyItems", () => {
  it.each([
    ['["Web診断","API診断"]', ["Web診断", "API診断"]],
    ["Item A; Item B", ["Item A", "Item B"]],
    ["[Web診断, API診断]", ["Web診断", "API診断"]],
    ["  ", []],
  ])("%s", (raw, expected) => {
    expect(parseSurveyItems(raw)).toEqual(expected);
  });
});
