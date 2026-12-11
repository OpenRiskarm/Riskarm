import type { AuthzTarget, FindingTestItem } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import {
  type FindingLinks,
  linkedAuthzCells,
  selectTestItems,
  summarizeLinkChanges,
  toggleAuthzCell,
} from "./finding-links";

const testItem = (id: number, endpointId: number, perspectiveId = 5): FindingTestItem => ({
  id,
  target: "ENDPOINT",
  endpointId,
  method: "GET",
  path: `/e${endpointId}`,
  perspective: { id: perspectiveId, title: `p${perspectiveId}` },
  deleted: false,
});

const flowItem = (id: number, flowId: number): FindingTestItem => ({
  id,
  target: "FLOW",
  flowId,
  flowName: `f${flowId}`,
  perspective: { id: 9, title: "p9" },
  deleted: false,
});

const links = (
  testItems: FindingTestItem[],
  ...locations: ([number, string, number | null] | [number, string, number, AuthzTarget])[]
): FindingLinks => ({
  testItems,
  locations: locations.map(([endpointId, parameter, roleId, target = "OWN"]) => ({
    endpointId,
    parameter,
    roleId,
    target,
  })),
  flowIds: [],
});

const withFlowIds = (base: FindingLinks, ...flowIds: number[]): FindingLinks => ({
  ...base,
  flowIds,
});

const cell = (endpointId: number, roleId: number, target: AuthzTarget = "OWN") => ({
  endpointId,
  roleId,
  target,
});

describe("linkedAuthzCells", () => {
  it("ロール付きの発生箇所から、重複の無いセルを作る", () => {
    expect(
      linkedAuthzCells(links([], [1, "", 10], [1, "id", 10], [2, "", null], [2, "", 11]).locations),
    ).toEqual([cell(1, 10), cell(2, 11)]);
  });
});

describe("selectTestItems", () => {
  it("診断観点の違う項目も選べ、ロールの無い発生箇所が無いエンドポイントだけ発生箇所に加える", () => {
    const a = testItem(1, 1, 5);
    const b = testItem(2, 2, 6);
    const c = testItem(3, 3, 7);
    expect(selectTestItems(links([], [1, "q", null]), [a, b, c], [], links([]))).toEqual(
      links([a, b, c], [1, "q", null], [2, "", null], [3, "", null]),
    );
  });

  it("認可のセルの発生箇所しか無いエンドポイントでも、診断項目を選ぶと発生箇所を加える", () => {
    const a = testItem(1, 1);
    // 先にセル → 後で診断項目の順で選んでも、診断項目と発生箇所が付く
    const withCell = toggleAuthzCell(links([]), cell(1, 10));
    expect(selectTestItems(withCell, [a], [], links([]))).toEqual(
      links([a], [1, "", 10], [1, "", null]),
    );
  });

  it("外すと、ダイアログを開いた後に加えた発生箇所のうち、ほかに選んでいる項目の無いエンドポイントのものだけ外す", () => {
    const a = testItem(1, 1, 5);
    const b = testItem(2, 1, 6);
    const c = testItem(3, 2);
    const initial = links([], [1, "", 10], [3, "id", null]);
    const selected = selectTestItems(initial, [a, b, c], [], initial);
    // 同じエンドポイントの b が残るので、エンドポイント 1 の発生箇所は残す
    expect(selectTestItems(selected, [], [a], initial)).toEqual(
      links([b, c], [1, "", 10], [3, "id", null], [1, "", null], [2, "", null]),
    );
    expect(selectTestItems(selected, [], [a, b, c], initial)).toEqual(initial);
  });

  it("開いた時点にあった発生箇所は、選んでから外しても、開いた時点で紐づいていた項目を外しても残す", () => {
    const a = testItem(1, 1);
    const b = testItem(2, 2);
    // 手で入力した (1, "", null) と、開く前に b の紐づけで加わった (2, "", null)
    const initial = links([b], [1, "", null], [2, "", null]);
    const selected = selectTestItems(initial, [a], [], initial);
    expect(selected).toEqual(links([b, a], [1, "", null], [2, "", null]));
    expect(selectTestItems(selected, [], [a, b], initial)).toEqual(
      links([], [1, "", null], [2, "", null]),
    );
  });

  it("開いた時点で紐づいていた項目は、外して選び直しても発生箇所を加えない", () => {
    // サーバーは新しく紐づけた項目のエンドポイントにだけ発生箇所を加える
    const a = testItem(1, 1);
    const initial = links([a]);
    const removed = selectTestItems(initial, [], [a], initial);
    expect(selectTestItems(removed, [a], [], initial)).toEqual(initial);
  });
});

describe("selectTestItems（遷移フローの項目）", () => {
  it("選ぶと発生箇所は加えずに遷移フローを加え、外すとこのダイアログで加えた遷移フローだけ外す", () => {
    const a = flowItem(1, 1);
    const b = flowItem(2, 1);
    const c = flowItem(3, 2);
    // 遷移フロー 3 は開いた時点で紐づいていた
    const initial = withFlowIds(links([]), 3);
    const selected = selectTestItems(initial, [a, b, c], [], initial);
    expect(selected).toEqual(withFlowIds(links([a, b, c]), 3, 1, 2));
    // 同じ遷移フローの b が残るので、遷移フロー 1 は残す
    expect(selectTestItems(selected, [], [a], initial)).toEqual(
      withFlowIds(links([b, c]), 3, 1, 2),
    );
    expect(selectTestItems(selected, [], [a, b, c], initial)).toEqual(initial);
  });

  it("開いた時点で紐づいていた項目は、外して選び直しても遷移フローを加えない", () => {
    const a = flowItem(1, 1);
    const initial = links([a]);
    const removed = selectTestItems(initial, [], [a], initial);
    expect(selectTestItems(removed, [a], [], initial)).toEqual(initial);
  });
});

describe("toggleAuthzCell", () => {
  it("セルを付けても診断項目は変わらず、外すとセルの発生箇所（パラメータ違いも）をすべて外す", () => {
    const a = testItem(1, 1);
    const linked = toggleAuthzCell(links([a], [1, "", null]), cell(1, 10));
    expect(linked).toEqual(links([a], [1, "", null], [1, "", 10]));
    const withParameter = links([a], [1, "", null], [1, "", 10], [1, "id", 10]);
    expect(toggleAuthzCell(withParameter, cell(1, 10))).toEqual(links([a], [1, "", null]));
  });
});

describe("toggleAuthzCell の対象", () => {
  it("自分のデータと他の利用者のデータを別のセルとして付け外しする", () => {
    const own = links([], [1, "", 10]);
    const both = toggleAuthzCell(own, cell(1, 10, "OTHER"));
    expect(both).toEqual(links([], [1, "", 10], [1, "", 10, "OTHER"]));
    expect(toggleAuthzCell(both, cell(1, 10))).toEqual(links([], [1, "", 10, "OTHER"]));
  });
});

describe("summarizeLinkChanges", () => {
  it("発生箇所・セル・診断項目・遷移フローの増減を数える", () => {
    const before = links([testItem(1, 1), testItem(2, 2)], [1, "", null], [2, "", 10]);
    const after = withFlowIds(
      links([testItem(2, 2), testItem(3, 3)], [2, "", 10], [3, "", null], [3, "", 11]),
      4,
    );
    expect(summarizeLinkChanges(before, after)).toEqual({
      addedLocations: 2,
      removedLocations: 1,
      addedCells: 1,
      removedCells: 0,
      addedTests: 1,
      removedTests: 1,
      addedFlows: 1,
      removedFlows: 0,
    });
  });
});
