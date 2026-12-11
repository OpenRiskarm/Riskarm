import { describe, expect, it } from "vitest";
import { fromDateTimeLocal, scanRunFormSchema, toDateTimeLocal, toScanRunInput } from "./schema";

describe("実行日時の変換", () => {
  it("ISO 8601 と datetime-local の値を相互に変換する", () => {
    const iso = "2026-10-01T01:30:00.000Z";
    const local = toDateTimeLocal(iso);
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocal(local)).toBe(iso);
  });
});

describe("scanRunFormSchema", () => {
  const base = { tool: " nuclei ", command: "", note: "", executedAt: "2026-10-01T10:30" };

  it("送信内容に変換し、未選択の行は除く", () => {
    const result = toScanRunInput(
      scanRunFormSchema.parse({
        ...base,
        endpoints: [{ endpointId: "2" }, { endpointId: "" }, { endpointId: "1" }],
      }),
    );
    expect(result).toEqual({
      tool: "nuclei",
      command: "",
      note: "",
      executedAt: fromDateTimeLocal("2026-10-01T10:30"),
      endpointIds: [2, 1],
    });
  });

  it("同じエンドポイントを2回選ぶと重複の行に誤りを示す", () => {
    const result = scanRunFormSchema.safeParse({
      ...base,
      endpoints: [{ endpointId: "1" }, { endpointId: "1" }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["endpoints", 1, "endpointId"]);
  });

  it("ツールと実行日時は必須", () => {
    const result = scanRunFormSchema.safeParse({
      ...base,
      tool: "",
      executedAt: "",
      endpoints: [],
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["tool", "executedAt"]);
  });
});
