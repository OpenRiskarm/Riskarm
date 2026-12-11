// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { buildDomain } from "../../test/fixtures";
import { renderWithProviders } from "../../test/test-utils";
import * as domainApi from "./api";
import { DomainEditPage } from "./pages/domain-edit-page";

vi.mock("./api", () => ({
  fetchDomainsApi: vi.fn(),
  fetchDomainOptionsApi: vi.fn().mockResolvedValue([]),
  fetchDomainApi: vi.fn(),
  createDomainApi: vi.fn(),
  updateDomainApi: vi.fn(),
  deleteDomainApi: vi.fn(),
  bulkDeleteDomainsApi: vi.fn(),
  bulkRestoreDomainsApi: vi.fn(),
  restoreDomainApi: vi.fn(),
}));

const mockDomain = buildDomain({ id: 5, name: "更新対象システム" });

describe("DomainEditPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
  });

  it("renders edit form with initial data and accessible back link", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);

    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/edit" element={<DomainEditPage />} />
      </Routes>,
      { route: "/domains/5/edit" },
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "ドメインの編集" })).toBeInTheDocument();
    });

    // パンくずのドメイン名からドメイン詳細へ戻れる
    expect(screen.getByRole("link", { name: "更新対象システム" })).toHaveAttribute(
      "href",
      "/domains/5",
    );
    expect(screen.getByDisplayValue("更新対象システム")).toBeInTheDocument();
  });

  it("submits update successfully and calls updateDomainApi", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockResolvedValue(mockDomain);
    vi.mocked(domainApi.updateDomainApi).mockResolvedValue({
      ...mockDomain,
      name: "更新後システム",
    });

    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/edit" element={<DomainEditPage />} />
      </Routes>,
      { route: "/domains/5/edit" },
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("更新対象システム")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "更新後システム" },
    });

    fireEvent.click(screen.getByRole("button", { name: "ドメインを保存" }));

    await waitFor(() => {
      expect(domainApi.updateDomainApi).toHaveBeenCalledWith(
        5,
        expect.objectContaining({
          name: "更新後システム",
        }),
      );
    });
  });

  it("取得に失敗したら、見つからない扱いにせずエラー内容を示す", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(new Error("サーバーに接続できません"));

    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/edit" element={<DomainEditPage />} />
      </Routes>,
      { route: "/domains/1/edit" },
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに接続できません");
    expect(screen.queryByText("ドメインが見つかりません。")).not.toBeInTheDocument();
  });

  it("renders not found state when the domain does not exist", async () => {
    vi.mocked(domainApi.fetchDomainApi).mockRejectedValue(
      new ApiError(
        404,
        { error: "診断対象ドメインが見つかりません" },
        "診断対象ドメインが見つかりません",
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/edit" element={<DomainEditPage />} />
      </Routes>,
      { route: "/domains/999/edit" },
    );

    await waitFor(() => {
      expect(screen.getByText("ドメインが見つかりません。")).toBeInTheDocument();
    });

    expect(screen.getByRole("link", { name: "ドメインに戻る" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });
});
