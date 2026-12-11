// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { Link, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as perspectiveApi from "./api";
import { PerspectiveAddPage } from "./pages/perspective-add-page";

vi.mock("../auth/api", () => ({ loginApi: vi.fn(), logoutApi: vi.fn(), checkAuthApi: vi.fn() }));
vi.mock("../templates/api", () => ({ fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]) }));
vi.mock("./api", () => ({
  fetchPerspectiveOptionsApi: vi.fn().mockResolvedValue([]),
  createPerspectiveApi: vi.fn(),
}));

const DRAFT = "riskarm:draft:v3:1:perspective:new";

describe("PerspectiveAddPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "member", isAdmin: false },
    });
  });

  it("登録の応答の前に画面を離れても、登録できた入力を下書きに残さない", async () => {
    let resolveCreate!: (perspective: perspectiveApi.Perspective) => void;
    vi.mocked(perspectiveApi.createPerspectiveApi).mockReturnValue(
      new Promise((resolve) => {
        resolveCreate = resolve;
      }),
    );
    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/perspectives/add" element={<PerspectiveAddPage />} />
      </Routes>,
      { route: "/perspectives/add" },
    );
    fireEvent.change(await screen.findByLabelText("タイトル"), { target: { value: "CSRF" } });
    fireEvent.click(screen.getByRole("button", { name: "診断観点を作成" }));
    await waitFor(() => expect(perspectiveApi.createPerspectiveApi).toHaveBeenCalled());
    unmount();
    // 画面を離れるときに書きかけとして保存した下書き
    expect(localStorage.getItem(DRAFT)).not.toBeNull();

    await act(async () => resolveCreate({ id: 9 } as perspectiveApi.Perspective));
    await waitFor(() => expect(localStorage.getItem(DRAFT)).toBeNull());
  });

  it("登録の応答の前に別の画面へ移ったら、応答が届いても詳細画面へ移らない", async () => {
    let resolveCreate!: (perspective: perspectiveApi.Perspective) => void;
    vi.mocked(perspectiveApi.createPerspectiveApi).mockReturnValue(
      new Promise((resolve) => {
        resolveCreate = resolve;
      }),
    );
    renderWithProviders(
      <>
        <Link to="/other">別の画面</Link>
        <Routes>
          <Route path="/perspectives/add" element={<PerspectiveAddPage />} />
          <Route path="/other" element={<p>別の画面の内容</p>} />
          <Route path="/perspectives/:id" element={<p>詳細画面</p>} />
        </Routes>
      </>,
      { route: "/perspectives/add" },
    );
    fireEvent.change(await screen.findByLabelText("タイトル"), { target: { value: "CSRF" } });
    fireEvent.click(screen.getByRole("button", { name: "診断観点を作成" }));
    await waitFor(() => expect(perspectiveApi.createPerspectiveApi).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("link", { name: "別の画面" }));
    expect(await screen.findByText("別の画面の内容")).toBeInTheDocument();

    await act(async () => resolveCreate({ id: 9 } as perspectiveApi.Perspective));
    await waitFor(() => expect(localStorage.getItem(DRAFT)).toBeNull());
    expect(window.location.pathname).toBe("/other");
  });

  it("入力欄から送信したら、保存中は入力欄が止まるので送信ボタンへフォーカスを移す", async () => {
    vi.mocked(perspectiveApi.createPerspectiveApi).mockReturnValue(new Promise(() => {}));
    renderWithProviders(
      <Routes>
        <Route path="/perspectives/add" element={<PerspectiveAddPage />} />
      </Routes>,
      { route: "/perspectives/add" },
    );
    const title = await screen.findByLabelText("タイトル");
    fireEvent.change(title, { target: { value: "CSRF" } });
    title.focus();
    // Enter での送信と同じく、フォーカスが入力欄にあるまま送信する
    fireEvent.submit(title.closest("form") as HTMLFormElement);
    await waitFor(() => expect(title).toBeDisabled());
    expect(screen.getByRole("button", { name: "診断観点を作成" })).toHaveFocus();
  });
});
