import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReferenceList } from "./reference-list";

const references = [
  { title: "SQL Injection", url: "https://owasp.org/sqli", publisher: "OWASP" },
  { title: "社内規程 第3条", url: "" },
];

describe("ReferenceList", () => {
  it("「タイトル（発行元）」を URL へのリンクにし、URL が無ければ文字だけを出す", () => {
    render(<ReferenceList references={references} />);

    expect(
      screen.getByRole("link", { name: "SQL Injection（OWASP）（新しいタブで開く）" }),
    ).toHaveAttribute("href", "https://owasp.org/sqli");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("社内規程 第3条")).toBeInTheDocument();
    expect(screen.queryByText("https://owasp.org/sqli")).not.toBeInTheDocument();
  });

  it("印刷用は URL も文字で出し、新しいタブの読み上げは付けない", () => {
    render(<ReferenceList references={references} print />);

    expect(screen.getByRole("link", { name: "SQL Injection（OWASP）" })).toBeInTheDocument();
    expect(screen.getByText("https://owasp.org/sqli")).toBeInTheDocument();
  });

  it("印刷用でも、URL がタイトルになっている参考文献は URL を2回出さない", () => {
    const url = "https://example.com/advisory";
    render(<ReferenceList references={[{ title: url, url }]} print />);

    expect(screen.getAllByText(url)).toHaveLength(1);
  });
});
