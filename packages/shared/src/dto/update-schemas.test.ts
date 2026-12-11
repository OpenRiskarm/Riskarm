import { describe, expect, it } from "vitest";
import { updateEndpointSchema } from "./endpoints";
import { updateFindingSchema } from "./findings";
import { updatePerspectiveSchema } from "./perspectives";
import { updateTemplateSchema } from "./templates";

// 更新の schema が既定値を補うと、省略した項目が既定値で上書きされて消える
describe("更新の schema は省略した項目を補わない", () => {
  it.each([
    ["Finding", updateFindingSchema, { version: 1 }],
    ["テンプレート", updateTemplateSchema, {}],
    ["診断観点", updatePerspectiveSchema, {}],
    ["エンドポイント", updateEndpointSchema, { version: 1 }],
  ] as const)("%s", (_, schema, input) => {
    expect(schema.parse(input)).toEqual(input);
  });
});
