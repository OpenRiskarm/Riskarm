import { ADMIN_REQUIRED } from "@riskarm/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "../../shared/api/client";
import { createBulkUndoToast } from "../../shared/components/bulk-undo-toast";
import { toast } from "../../shared/components/toast";
import { FormDraftScope } from "../../shared/hooks/use-form-draft";
import * as authApi from "./api";
import { AuthProvider, useAuth } from "./auth-context";

vi.mock("./api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

let logout: () => Promise<void> = async () => {};
let loadingHistory: boolean[] = [];

function Probe() {
  const auth = useAuth();
  logout = auth.logout;
  loadingHistory.push(auth.isLoading);
  const scope = useContext(FormDraftScope);
  return (
    <>
      <span>scope:{scope ?? "none"}</span>
      <span>admin:{String(auth.user?.isAdmin)}</span>
    </>
  );
}

function renderAuth() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("AuthProvider と下書き", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("ログイン中のユーザーを下書きの保存先として渡す", async () => {
    localStorage.setItem("riskarm_token", "t");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "u", isAdmin: false },
    });
    renderAuth();
    expect(await screen.findByText("scope:7")).toBeInTheDocument();
  });

  it("ログアウトすると端末に残った下書きを消す", async () => {
    localStorage.setItem("riskarm_token", "t");
    localStorage.setItem("riskarm:draft:v3:7:finding:1", "{}");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "u", isAdmin: false },
    });
    vi.mocked(authApi.logoutApi).mockResolvedValue(undefined as never);
    renderAuth();
    await screen.findByText("scope:7");

    await act(() => logout());
    expect(localStorage.getItem("riskarm:draft:v3:7:finding:1")).toBeNull();
    await waitFor(() => expect(screen.getByText("scope:none")).toBeInTheDocument());
  });

  it("ログアウトすると一括操作の「元に戻す」を出したトーストを閉じ、元に戻す対象の記録も消す", async () => {
    localStorage.setItem("riskarm_token", "t");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "u", isAdmin: false },
    });
    vi.mocked(authApi.logoutApi).mockResolvedValue(undefined as never);
    const success = vi.spyOn(toast, "success").mockReturnValue("bulk");
    const dismiss = vi.spyOn(toast, "dismiss").mockReturnValue("bulk");
    const bulkToast = createBulkUndoToast<"assignee">("auth-test-bulk");
    renderAuth();
    await screen.findByText("scope:7");
    bulkToast.begin()("1件の担当者を変えました", {
      undo: () => {},
      changed: { field: "assignee", ids: [1] },
    });

    await act(() => logout());
    expect(dismiss).toHaveBeenCalledWith("auth-test-bulk");
    // 次のユーザーが同じ行を変えても、前のユーザーの一括操作の対象として扱わない
    dismiss.mockClear();
    bulkToast.dismissForRowChange(1, ["assignee"]);
    expect(dismiss).not.toHaveBeenCalled();
    success.mockRestore();
    dismiss.mockRestore();
  });

  it("ログアウトの前に始めた一括操作の応答がログアウトの後に届いても、トーストを出さず、元に戻す対象にも記録しない", async () => {
    localStorage.setItem("riskarm_token", "t");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "u", isAdmin: false },
    });
    vi.mocked(authApi.logoutApi).mockResolvedValue(undefined as never);
    const success = vi.spyOn(toast, "success").mockReturnValue("bulk");
    const dismiss = vi.spyOn(toast, "dismiss").mockReturnValue("bulk");
    const bulkToast = createBulkUndoToast<"assignee">("auth-test-late-bulk");
    renderAuth();
    await screen.findByText("scope:7");
    const showResult = bulkToast.begin();

    await act(() => logout());
    showResult("1件の担当者を変えました", {
      undo: () => {},
      changed: { field: "assignee", ids: [1] },
    });

    expect(success).not.toHaveBeenCalled();
    dismiss.mockClear();
    bulkToast.dismissForRowChange(1, ["assignee"]);
    expect(dismiss).not.toHaveBeenCalled();
    success.mockRestore();
    dismiss.mockRestore();
  });

  it("セッション切れ（401）では下書きを消さない（再ログイン後に復元できる）", async () => {
    localStorage.setItem("riskarm_token", "t");
    localStorage.setItem("riskarm:draft:v3:7:finding:1", "{}");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 7, username: "u", isAdmin: false },
    });
    renderAuth();
    await screen.findByText("scope:7");

    act(() => {
      window.dispatchEvent(new CustomEvent("riskarm:unauthorized"));
    });
    expect(localStorage.getItem("riskarm:draft:v3:7:finding:1")).toBe("{}");
  });
});

describe("AuthProvider と管理者権限の変更", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("403 admin_required ではユーザーだけを取り直し、読み込み中にしない。同時の 403 は1回にまとめる", async () => {
    localStorage.setItem("riskarm_token", "t");
    const admin = { id: 7, username: "u", isAdmin: true };
    let finishRecheck: () => void = () => {};
    vi.mocked(authApi.checkAuthApi)
      .mockResolvedValueOnce({ user: admin })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRecheck = () => resolve({ user: { ...admin, isAdmin: false } });
          }),
      );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(ADMIN_REQUIRED, { status: 403 })),
    );
    renderAuth();
    await screen.findByText("admin:true");
    loadingHistory = [];

    const errors = await Promise.all(
      ["/api/users", "/api/settings"].map((path) => apiFetch(path).catch((error) => error)),
    );
    expect(errors.every((error) => error instanceof ApiError && error.status === 403)).toBe(true);
    act(() => finishRecheck());

    expect(await screen.findByText("admin:false")).toBeInTheDocument();
    expect(authApi.checkAuthApi).toHaveBeenCalledTimes(2);
    expect(loadingHistory).not.toContain(true);
  });

  it("確認に失敗した後の 403 admin_required では改めて確認する", async () => {
    localStorage.setItem("riskarm_token", "t");
    const admin = { id: 7, username: "u", isAdmin: true };
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(authApi.checkAuthApi)
      .mockResolvedValueOnce({ user: admin })
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ user: { ...admin, isAdmin: false } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(ADMIN_REQUIRED, { status: 403 })),
    );
    renderAuth();
    await screen.findByText("admin:true");

    await apiFetch("/api/users").catch(() => {});
    await waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(
        "管理者権限の確認に失敗しました",
        expect.any(Error),
      ),
    );
    await apiFetch("/api/users").catch(() => {});

    expect(await screen.findByText("admin:false")).toBeInTheDocument();
    expect(authApi.checkAuthApi).toHaveBeenCalledTimes(3);
  });

  it("確認の間にログインし直していたら、古いトークンの結果でユーザーを上書きしない", async () => {
    localStorage.setItem("riskarm_token", "t");
    const admin = { id: 7, username: "u", isAdmin: true };
    let finishRecheck: () => void = () => {};
    vi.mocked(authApi.checkAuthApi)
      .mockResolvedValueOnce({ user: admin })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRecheck = () => resolve({ user: { ...admin, isAdmin: false } });
          }),
      );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(ADMIN_REQUIRED, { status: 403 })),
    );
    renderAuth();
    await screen.findByText("admin:true");

    await apiFetch("/api/users").catch(() => {});
    localStorage.setItem("riskarm_token", "t2");
    await act(async () => finishRecheck());

    expect(screen.getByText("admin:true")).toBeInTheDocument();
  });
});
