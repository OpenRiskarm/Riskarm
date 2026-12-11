// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RiskBadge } from "./risk-badge";
import { StatusBadge } from "./status-badge";

describe("RiskBadge", () => {
  it.each(["緊急", "高", "中", "低", "その他", "未検出"] as const)("%s を表示する", (level) => {
    render(<RiskBadge level={level} />);
    // 一覧の各行がライブリージョンにならないよう、role は付けない
    expect(screen.getByText(level)).not.toHaveAttribute("role");
  });
});

describe("StatusBadge", () => {
  it.each([
    ["NOT_STARTED", "未着手"],
    ["WIP", "診断中"],
    ["COMPLETED", "レビュー待ち"],
    ["REVIEWED", "レビュー完了"],
  ] as const)("%s を日本語ラベルで表示する", (status, label) => {
    render(<StatusBadge status={status} />);
    expect(screen.getByText(label)).not.toHaveAttribute("role");
  });
});
