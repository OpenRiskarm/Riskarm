// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConfirm, listResponse, openMenu, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "./api";
import { DomainListPage } from "./pages/domain-list-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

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

const mockDomains: domainApi.Domain[] = [
  {
    id: 1,
    name: "Alpha Domain",
    description: "Scope A",
    url: "https://alpha.example.com",
    startDate: "2026-09-01T00:00:00.000Z",
    endDate: "2026-09-10T00:00:00.000Z",
    surveyItems: ["Web診断"],
    attributeIds: [],
    createdAt: "2026-09-01T00:00:00.000Z",
    deleted: false,
    deletedAt: null,
  },
];

/** 行末の「…」メニューを開く */
describe("DomainListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
  });

  it("renders domain list for general member without delete button", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    expect(screen.getByRole("heading", { name: "ドメイン" })).toBeInTheDocument();
    expect(screen.getByText("https://alpha.example.com")).toBeInTheDocument();
    expect(screen.getByText("Scope A")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Alpha Domain" })).toHaveAttribute(
      "href",
      "/domains/1",
    );
    expect(screen.getByRole("link", { name: "ドメインを追加" })).toHaveAttribute(
      "href",
      "/domains/add",
    );
    await openMenu("ドメイン Alpha Domain の操作");
    await screen.findByRole("menu");
    expect(screen.getByRole("menuitem", { name: "編集" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "削除" })).not.toBeInTheDocument();
  });

  it("行のメニューの「編集」で編集画面へ移る", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(
      <Routes>
        <Route path="/domains" element={<DomainListPage />} />
        <Route path="/domains/:id/edit" element={<p>edit page</p>} />
      </Routes>,
      { route: "/domains" },
    );

    await openMenu("ドメイン Alpha Domain の操作");
    await screen.findByRole("menu");
    const edit = screen.getByRole("menuitem", { name: "編集" });
    expect(edit).toHaveAttribute("href", "/domains/1/edit");
    fireEvent.click(edit);
    expect(await screen.findByText("edit page")).toBeInTheDocument();
  });

  it("renders delete button for admin user", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    await openMenu("ドメイン Alpha Domain の操作");
    await screen.findByRole("menu");
    expect(screen.getByRole("menuitem", { name: "削除" })).toBeInTheDocument();
  });

  it("handles delete action when confirmed by admin", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));
    vi.mocked(domainApi.deleteDomainApi).mockResolvedValue({ success: true, id: 1 });

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    await openMenu("ドメイン Alpha Domain の操作");
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));

    await answerConfirm("ドメイン「Alpha Domain」を削除してもよろしいですか？", "confirm");
    await waitFor(() => {
      expect(domainApi.deleteDomainApi).toHaveBeenCalledWith(1);
    });
  });

  it("does not delete domain when admin cancels confirmation", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    await openMenu("ドメイン Alpha Domain の操作");
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));

    await answerConfirm(/Alpha Domain/, "cancel");
    expect(domainApi.deleteDomainApi).not.toHaveBeenCalled();
  });

  it("renders empty state when no domains exist", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse([]));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("ドメインはまだありません。")).toBeInTheDocument();
    });
  });

  it("shows CSV bulk add button for admin with link to /domains/bulk-add", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 2, username: "admin", isAdmin: true },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    const bulkBtn = screen.getByRole("link", { name: "ドメインをインポート" });
    expect(bulkBtn).toBeInTheDocument();
    expect(bulkBtn).toHaveAttribute("href", "/domains/bulk-add");
  });

  it("does not show CSV bulk add button for general member", async () => {
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
    vi.mocked(domainApi.fetchDomainsApi).mockResolvedValue(listResponse(mockDomains));

    renderWithProviders(<DomainListPage />);

    await waitFor(() => {
      expect(screen.getByText("Alpha Domain")).toBeInTheDocument();
    });

    expect(screen.queryByRole("link", { name: "ドメインをインポート" })).not.toBeInTheDocument();
  });
});
