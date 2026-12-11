import { describe, expect, it } from "vitest";
import { fromLocationRows, parseRoleChoice, roleChoiceValue } from "./schema";

describe("ロールの選択欄の値", () => {
  it("自分のデータはロールの id だけにし、他の利用者のデータと往復できる", () => {
    expect(roleChoiceValue(5, "OWN")).toBe("5");
    expect(parseRoleChoice(roleChoiceValue(5, "OTHER"))).toEqual({ roleId: 5, target: "OTHER" });
    expect(parseRoleChoice("5")).toEqual({ roleId: 5, target: "OWN" });
    expect(parseRoleChoice("")).toEqual({ roleId: null, target: "OWN" });
  });

  it("対象を追加する前の下書きの行もそのまま送れる", () => {
    expect(fromLocationRows([{ endpointId: "1", roleId: "5", parameter: "" }])).toEqual([
      { endpointId: 1, parameter: "", roleId: 5, target: "OWN" },
    ]);
  });
});
