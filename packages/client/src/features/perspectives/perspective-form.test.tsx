// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as categoriesApi from "../../shared/api/perspective-categories";
import { chooseInCombobox, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import type * as perspectiveApi from "./api";
import { PerspectiveForm } from "./components/perspective-form";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../templates/api", () => ({
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([
    {
      id: 1,
      label: "SQLインジェクション",
      category: "",
      attributeIds: [],
      riskLevel: "高",
      notFound: false,
    },
    { id: 2, label: "XSS", category: "", attributeIds: [], riskLevel: "中", notFound: false },
  ]),
}));

vi.mock("../../shared/api/perspective-categories", () => ({
  fetchPerspectiveCategoriesApi: vi.fn(),
}));

const existing: perspectiveApi.Perspective = {
  id: 5,
  title: "反射型 XSS",
  category: "入力値検証",
  description: "説明",
  procedure: "手順",
  remediation: "対策",
  references: [{ title: "WSTG", url: "https://owasp.org/" }],
  target: "ENDPOINT",
  appliesToMethods: ["GET", "PROPFIND"],
  attributeIds: [],
  defaultTemplateId: 2,
  domain: null,
  sortOrder: 20,
  deleted: false,
  deletedAt: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
};

describe("PerspectiveForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    // 分類の候補は、サーバーが診断観点の表示順で返す
    vi.mocked(categoriesApi.fetchPerspectiveCategoriesApi).mockResolvedValue([
      "認証",
      "入力値検証",
    ]);
  });

  it("タイトルが空、表示順が整数でなければ送信しない", async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<PerspectiveForm cancelTo="/perspectives" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("表示順"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("タイトルを入力してください")).toBeInTheDocument();
    expect(screen.getByText("表示順は整数で入力してください")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("入力した値を API の形で送信する", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<PerspectiveForm cancelTo="/perspectives" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: " CSRF " } });
    await chooseInCombobox(screen.getByRole("button", { name: /^分類/ }), "認証");
    fireEvent.click(screen.getByRole("checkbox", { name: "POST" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "DELETE" }));
    fireEvent.change(screen.getByLabelText("表示順"), { target: { value: "30" } });

    fireEvent.click(screen.getByRole("button", { name: /^既定のテンプレート( |$)/ }));
    fireEvent.click(await screen.findByRole("option", { name: "SQLインジェクション (高)" }));

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(onSubmit.mock.lastCall?.[0]).toEqual({
        title: "CSRF",
        category: "認証",
        description: "",
        procedure: "",
        remediation: "",
        references: [],
        target: "ENDPOINT",
        appliesToMethods: ["POST", "DELETE"],
        attributeIds: [],
        defaultTemplateId: 1,
        sortOrder: 30,
      });
    });
  });

  it("遷移フローを対象にすると対象メソッドを隠し、対象メソッドを空で送る", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<PerspectiveForm cancelTo="/perspectives" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "手順飛ばし" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "POST" }));
    fireEvent.click(screen.getByRole("radio", { name: "遷移フロー" }));
    expect(screen.queryByRole("checkbox", { name: "POST" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(onSubmit.mock.lastCall?.[0]).toMatchObject({ target: "FLOW", appliesToMethods: [] }),
    );
  });

  it("既存の値を保ったまま、既定のテンプレートを外して送信する", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(
      <PerspectiveForm cancelTo="/perspectives" initialData={existing} onSubmit={onSubmit} />,
    );

    // 一覧に無い拡張メソッドも選択済みとして残す
    expect(screen.getByRole("checkbox", { name: "PROPFIND" })).toBeChecked();

    const templateTrigger = screen.getByRole("button", { name: /^既定のテンプレート( |$)/ });
    await waitFor(() => expect(templateTrigger).toHaveTextContent("XSS"));
    fireEvent.click(templateTrigger);
    fireEvent.click(await screen.findByRole("option", { name: "なし" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(onSubmit.mock.lastCall?.[0]).toEqual({
        title: "反射型 XSS",
        category: "入力値検証",
        description: "説明",
        procedure: "手順",
        remediation: "対策",
        references: [{ title: "WSTG", url: "https://owasp.org/" }],
        target: "ENDPOINT",
        appliesToMethods: ["GET", "PROPFIND"],
        attributeIds: [],
        defaultTemplateId: null,
        sortOrder: 20,
      });
    });
  });
});
