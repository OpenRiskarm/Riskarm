// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FindingContentSections, type FindingContentSectionsProps } from "./content-sections";

const content = (reproductionSteps: string[]): FindingContentSectionsProps["content"] => ({
  notFound: false,
  severityReason: "",
  feasibilityReason: "",
  description: "",
  reproductionSteps,
  solutions: "",
  otherRemarks: "",
  references: [],
});

const stepsSection = () => {
  const section = screen.getByRole("heading", { name: "再現手順" }).closest("section");
  if (!section) throw new Error("再現手順の節がありません");
  return section;
};

describe("FindingContentSections の再現手順", () => {
  it("空の手順を除いて表示する", () => {
    render(<FindingContentSections content={content(["開く", " ", "送信"])} />);
    const items = within(stepsSection()).getAllByRole("listitem");
    expect(items.map((item) => item.textContent?.trim())).toEqual(["開く", "送信"]);
  });

  it.each([[[""]], [[]]])("手順が %j なら一覧を出さない", (steps) => {
    render(<FindingContentSections content={content(steps)} />);
    expect(within(stepsSection()).queryByRole("list")).toBeNull();
  });
});
