// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Link, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "./api";
import { DomainAddPage } from "./pages/domain-add-page";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../attributes/api", () => ({ fetchAttributesApi: vi.fn().mockResolvedValue([]) }));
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

describe("DomainAddPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
  });

  it("属性が無いときの「属性を追加」で画面を離れても、戻ると入力を復元できる", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/domains/add" element={<DomainAddPage />} />
        <Route path="/attributes" element={<Link to="/domains/add">ドメインの追加へ</Link>} />
      </Routes>,
      { route: "/domains/add" },
    );
    // リンクはログイン中のユーザーを読み込んだ後に出る（下書きはユーザーごとに保存する）
    const addAttribute = await screen.findByRole("link", { name: "属性を追加" });
    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "書きかけのドメイン" },
    });
    fireEvent.click(addAttribute);
    fireEvent.click(await screen.findByRole("link", { name: "ドメインの追加へ" }));

    fireEvent.click(await screen.findByRole("button", { name: "復元" }));
    expect(screen.getByLabelText(/ドメイン名/)).toHaveValue("書きかけのドメイン");
  });

  it("renders page title and back link with accessible name", () => {
    renderWithProviders(
      <Routes>
        <Route path="/domains/add" element={<DomainAddPage />} />
      </Routes>,
      { route: "/domains/add" },
    );

    expect(screen.getByRole("heading", { name: "ドメインの追加" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ドメイン" })).toHaveAttribute("href", "/domains");
  });

  it("submits new domain successfully and calls createDomainApi", async () => {
    vi.mocked(domainApi.createDomainApi).mockResolvedValue({
      id: 10,
      name: "新規システム",
      description: "",
      url: "https://new.example.com",
      startDate: "2026-09-01",
      endDate: "2026-09-30",
      surveyItems: ["Web"],
      attributeIds: [],
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
      deletedAt: null,
    });

    renderWithProviders(
      <Routes>
        <Route path="/domains/add" element={<DomainAddPage />} />
      </Routes>,
      { route: "/domains/add" },
    );

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "新規システム" },
    });
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://new.example.com" },
    });

    fireEvent.click(screen.getByRole("button", { name: "ドメインを追加" }));

    await waitFor(() => {
      expect(domainApi.createDomainApi).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "新規システム",
          url: "https://new.example.com",
        }),
      );
    });
  });
});
