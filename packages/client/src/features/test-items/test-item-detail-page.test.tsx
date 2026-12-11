// @vitest-environment jsdom
import type { TestItemDetailResponse } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as api from "./api";
import { TestItemDetailPage } from "./pages/test-item-detail-page";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../users/api", () => ({ fetchUserOptionsApi: vi.fn().mockResolvedValue([]) }));
vi.mock("./api", () => ({ fetchTestItemApi: vi.fn(), updateTestItemApi: vi.fn() }));

const detail: TestItemDetailResponse = {
  id: 10,
  domainId: 2,
  endpointId: 1,
  flowId: null,
  perspectiveId: 1,
  progress: "WIP",
  result: "UNDETERMINED",
  assigneeUserId: null,
  note: "",
  version: 1,
  deleted: false,
  deletedAt: null,
  createdAt: "",
  updatedAt: "",
  domain: { id: 2, name: "別のドメイン", deleted: false },
  endpoint: { id: 1, method: "GET", origin: "", path: "/a", deleted: false },
  flow: null,
  perspective: {
    id: 1,
    title: "XSS",
    category: "入力",
    description: "",
    procedure: "",
    remediation: "",
    references: [],
    defaultTemplateId: null,
    deleted: false,
  },
  assignee: null,
  relatedFindings: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("riskarm_token", "dummy-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin: false },
  });
  vi.mocked(api.fetchTestItemApi).mockResolvedValue(detail);
});

function renderPage(route = "/domains/2/tests/10") {
  return renderWithProviders(
    <Routes>
      <Route path="/domains/:id/tests/:testId" element={<TestItemDetailPage />} />
    </Routes>,
    { route },
  );
}

describe("TestItemDetailPage", () => {
  it("URL のドメインと項目のドメインが違えば、項目のドメインの詳細へ移る", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/domains/:id/tests/:testId" element={<TestItemDetailPage />} />
      </Routes>,
      { route: "/domains/1/tests/10" },
    );
    expect(await screen.findByRole("heading", { name: "XSS" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/domains/2/tests/10");
    expect(screen.getByRole("link", { name: "別のドメイン" })).toHaveAttribute(
      "href",
      "/domains/2",
    );
  });

  it("結果が脆弱性ありでなければ「Findingを作成」を押せず、理由をツールチップと読み上げで示す", async () => {
    renderPage();
    const button = await screen.findByRole("button", { name: "Findingを作成" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("結果が「脆弱性あり」のときに作成できます");
    fireEvent.focus(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "結果が「脆弱性あり」のときに作成できます",
    );
  });

  it("進捗・結果の保存が失敗したら値を戻して通知し、成功したら保存したことを示す", async () => {
    const error = vi.spyOn(toast, "error");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.updateTestItemApi).mockRejectedValueOnce(new Error("500"));
    renderPage();
    const result = await screen.findByRole("radiogroup", { name: "結果" });
    fireEvent.click(within(result).getByRole("radio", { name: "問題なし" }));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(consoleError).toHaveBeenCalled();
    await waitFor(() =>
      expect(within(result).getByRole("radio", { name: "未判定" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    expect(screen.queryByText("保存しました")).not.toBeInTheDocument();
    consoleError.mockRestore();

    vi.mocked(api.updateTestItemApi).mockResolvedValueOnce({ ...detail, progress: "COMPLETED" });
    const progress = screen.getByRole("radiogroup", { name: "進捗" });
    fireEvent.click(within(progress).getByRole("radio", { name: "完了" }));
    expect(await screen.findByText("保存しました")).toBeInTheDocument();
  });
});
