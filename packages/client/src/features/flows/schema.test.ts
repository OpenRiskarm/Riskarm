import type { FlowResponse } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { flowFormSchema, toFlowFormValues, toFlowInput } from "./schema";

const flow: FlowResponse = {
  id: 1,
  domainId: 1,
  name: "購入",
  description: "",
  version: 1,
  deleted: false,
  deletedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  steps: [
    {
      content: "カートに入れる",
      endpoint: { id: 3, method: "POST", origin: "", path: "/cart", deleted: false },
      role: { id: 2, name: "一般", deleted: true },
    },
    { content: "メールを受信する", endpoint: null, role: null },
  ],
};

describe("toFlowInput", () => {
  it("本文の value を content にし、選択した id を数値で送る", () => {
    const values = flowFormSchema.parse(toFlowFormValues(flow));
    expect(toFlowInput(values)).toEqual({
      name: "購入",
      description: "",
      steps: [
        { content: "カートに入れる", endpointId: 3, roleId: 2 },
        { content: "メールを受信する", endpointId: null, roleId: null },
      ],
    });
  });

  it("前後の空白を除き、本文もエンドポイントもロールも空のステップだけを除く", () => {
    const values = flowFormSchema.parse({
      name: " 購入 ",
      description: "",
      steps: [
        { value: " 送信 ", endpointId: "", roleId: "" },
        { value: "  ", endpointId: "", roleId: "" },
        { value: "", endpointId: "5", roleId: "" },
        { value: "", endpointId: "", roleId: "7" },
      ],
    });
    expect(toFlowInput(values)).toEqual({
      name: "購入",
      description: "",
      steps: [
        { content: "送信", endpointId: null, roleId: null },
        { content: "", endpointId: 5, roleId: null },
        { content: "", endpointId: null, roleId: 7 },
      ],
    });
  });

  it("新しい遷移フローとステップの無い遷移フローは、空のステップを 1 つ入力欄に出す", () => {
    const empty = [{ value: "", endpointId: "", roleId: "" }];
    expect(toFlowFormValues(null).steps).toEqual(empty);
    expect(toFlowFormValues({ ...flow, steps: [] }).steps).toEqual(empty);
  });
});
