// @vitest-environment jsdom
import type { TemplateRevisionSnapshot } from "@riskarm/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import * as revisionApi from "../../shared/components/revision-history/revision-api";
import { beforeUnloadPrevented, renderWithProviders } from "../../test/test-utils";
import * as attributesApi from "../attributes/api";
import * as authApi from "../auth/api";
import * as templateApi from "./api";
import { TemplateEditPage } from "./pages/template-edit-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchTemplatesApi: vi.fn(),
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]),
  fetchTemplateApi: vi.fn(),
  createTemplateApi: vi.fn(),
  updateTemplateApi: vi.fn(),
  deleteTemplateApi: vi.fn(),
  bulkDeleteTemplatesApi: vi.fn(),
  bulkRestoreTemplatesApi: vi.fn(),
}));

vi.mock("../../shared/api/perspective-categories", () => ({
  fetchPerspectiveCategoriesApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../shared/components/revision-history/revision-api", () => ({
  fetchRevisionListApi: vi.fn(),
  fetchRevisionApi: vi.fn(),
}));

const current: templateApi.Template = {
  id: 1,
  title: "XSS（反射型）",
  notFound: false,
  severity: "中",
  feasibility: "中",
  riskLevel: "中",
  severityReason: "",
  feasibilityReason: "",
  description: "今の説明",
  reproductionSteps: [""],
  solutions: "",
  otherRemarks: "",
  references: [],
  category: "",
  attributeIds: [],
  deleted: false,
  deletedAt: null,
};

const v1: TemplateRevisionSnapshot = { ...current, title: "XSS", description: "前の説明" };

describe("TemplateEditPage のバージョンの読み込み", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "member-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue(current);
    vi.mocked(revisionApi.fetchRevisionApi).mockResolvedValue({ version: 1, snapshot: v1 });
    vi.mocked(templateApi.updateTemplateApi).mockResolvedValue(current);
  });

  it("?revision のバージョンの内容で入力を置き換え、未保存の変更として保存できる", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id/edit" element={<TemplateEditPage />} />
        <Route path="/templates/:id" element={<p>詳細</p>} />
      </Routes>,
      { route: "/templates/1/edit?revision=1" },
    );

    const title = await screen.findByRole("textbox", { name: /タイトル/ });
    await waitFor(() => expect(title).toHaveValue("XSS"));
    expect(
      screen.getByText("v1 の内容を読み込みました。保存すると新しいバージョンとして記録されます。"),
    ).toHaveAttribute("role", "status");
    expect(revisionApi.fetchRevisionApi).toHaveBeenCalledWith("/api/templates/1", 1);
    // 読み込んだら URL から外し、再読み込みでもう一度入れない
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(beforeUnloadPrevented()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "テンプレートを保存" }));

    await waitFor(() =>
      expect(templateApi.updateTemplateApi).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ title: "XSS", description: "前の説明" }),
      ),
    );
  });
  it("バージョンの属性のうち削除された属性は、外せるよう削除された属性として示す", async () => {
    vi.mocked(attributesApi.fetchAttributesApi).mockResolvedValue([
      { id: 1, name: "AWS", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    ]);
    vi.mocked(revisionApi.fetchRevisionApi).mockResolvedValue({
      version: 1,
      snapshot: { ...v1, attributeIds: [1, 999] },
    });
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id/edit" element={<TemplateEditPage />} />
      </Routes>,
      { route: "/templates/1/edit?revision=1" },
    );

    expect(await screen.findByText("削除された属性")).toBeInTheDocument();
    expect(screen.getByText("AWS")).toBeInTheDocument();
  });

  it("バージョンを読み込めなければ、入力できる編集画面の代わりに失敗を示し、再試行でバージョンの内容を入れた編集画面を出す", async () => {
    vi.mocked(revisionApi.fetchRevisionApi).mockRejectedValueOnce(new Error("通信できません"));
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id/edit" element={<TemplateEditPage />} />
      </Routes>,
      { route: "/templates/1/edit?revision=1" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("v1 の内容を読み込めませんでした");
    expect(screen.queryByRole("textbox", { name: /タイトル/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "更新履歴に戻る" })).toHaveAttribute(
      "href",
      "/templates/1/history",
    );

    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    const title = await screen.findByRole("textbox", { name: /タイトル/ });
    await waitFor(() => expect(title).toHaveValue("XSS"));
  });

  it("無いバージョンは、取り直さずに見つからないことを示す", async () => {
    vi.mocked(revisionApi.fetchRevisionApi).mockRejectedValue(
      new ApiError(
        404,
        { error: "指定のバージョンが見つかりません" },
        "指定のバージョンが見つかりません",
      ),
    );
    renderWithProviders(
      <Routes>
        <Route path="/templates/:id/edit" element={<TemplateEditPage />} />
      </Routes>,
      { route: "/templates/1/edit?revision=9" },
    );

    expect(await screen.findByText("v9 が見つかりません。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();
  });
});
