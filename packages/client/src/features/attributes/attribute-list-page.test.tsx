// @vitest-environment jsdom
import type { AttributeResponse } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../../shared/components/toast";
import { openMenu, renderWithProviders } from "../../test/test-utils";
import { AttributeListPage } from "./pages/attribute-list-page";

// setup が空の一覧に置き換えているので、この画面では fetch の応答を使う
vi.unmock("./api");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const row = (id: number, name: string): AttributeResponse => ({
  id,
  name,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
});

describe("AttributeListPage", () => {
  let stored: AttributeResponse[];

  beforeEach(() => {
    stored = [row(1, "AWS"), row(3, "GCP")];
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/auth/check") return json({ id: 1, username: "admin", isAdmin: true });
        if (path === "/api/attributes/bulk/delete") {
          const { ids } = JSON.parse(String(init?.body));
          stored = stored.filter((a) => !ids.includes(a.id));
          return json({ deletedIds: ids });
        }
        if (init?.method === "POST") {
          const { name } = JSON.parse(String(init.body));
          if (stored.some((a) => a.name === name)) return json({ error: "重複" }, 409);
          stored = [...stored, row(2, name)];
          return json(stored.at(-1), 201);
        }
        if (path === "/api/attributes/usage") {
          return json({
            1: { perspectives: 2, templates: 1, domains: 0 },
            3: { perspectives: 1, templates: 0, domains: 4 },
          });
        }
        if (init?.method === "PUT") {
          const { name } = JSON.parse(String(init.body));
          if (stored.some((a) => a.name === name)) return json({ error: "重複" }, 409);
          stored = stored.map((a) => (`/api/attributes/${a.id}` === path ? { ...a, name } : a));
          return json(stored.find((a) => a.name === name));
        }
        if (init?.method === "DELETE") {
          stored = stored.filter((a) => `/api/attributes/${a.id}` !== path);
          return json({ success: true });
        }
        return json(stored);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem("riskarm:pageSize");
  });

  it("追加した属性を一覧に表示し、重複した名前は欄のエラーにする", async () => {
    renderWithProviders(<AttributeListPage />);
    const input = await screen.findByLabelText(/^新しい属性/);

    fireEvent.input(input, { target: { value: "AWS" } });
    fireEvent.click(screen.getByRole("button", { name: "属性を追加" }));
    expect(await screen.findByText("同じ名前の属性があります")).toBeInTheDocument();

    fireEvent.input(input, { target: { value: "LLM" } });
    fireEvent.click(screen.getByRole("button", { name: "属性を追加" }));
    expect(await screen.findByRole("cell", { name: "LLM" })).toBeInTheDocument();
    await waitFor(() => expect(input).toHaveValue(""));
    // 使用数は 3 つの表の全行を読むので、追加では取り直さない
    const usageFetches = vi
      .mocked(fetch)
      .mock.calls.filter(([path]) => path === "/api/attributes/usage");
    expect(usageFetches).toHaveLength(1);
  });

  it("名前で検索し、条件を URL に残す", async () => {
    renderWithProviders(<AttributeListPage />);
    expect(await screen.findByRole("cell", { name: "AWS" })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "名前で検索" }), {
      target: { value: "gc" },
    });

    await waitFor(() => expect(screen.queryByRole("cell", { name: "AWS" })).toBeNull());
    expect(screen.getByRole("cell", { name: "GCP" })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe("?name=gc"));
  });

  it("名前の変更は重複を欄のエラーだけで示し、保存したら通知せずに行の操作のボタンへフォーカスを戻す", async () => {
    const errorToast = vi.spyOn(toast, "error");
    const successToast = vi.spyOn(toast, "success");
    renderWithProviders(<AttributeListPage />);
    await screen.findByRole("cell", { name: "AWS" });
    await openMenu("属性「AWS」の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "名前を変更" }));
    const input = screen.getByLabelText("属性「AWS」の新しい名前");
    // メニューは閉じた後に開いたボタンへフォーカスを戻すので、それを待ってから確かめる
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(input).toHaveFocus();

    fireEvent.input(input, { target: { value: "GCP" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText("同じ名前の属性があります")).toBeInTheDocument();
    expect(errorToast).not.toHaveBeenCalled();

    fireEvent.input(input, { target: { value: "Azure" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    const menuButton = await screen.findByRole("button", { name: "属性「Azure」の操作" });
    await waitFor(() => expect(menuButton).toHaveFocus());
    expect(successToast).not.toHaveBeenCalled();
  });

  it("検索の条件に合わなくなる名前に変えたら、同じページの隣の行へフォーカスを移す", async () => {
    stored = [row(1, "AWS"), row(3, "Azure")];
    renderWithProviders(<AttributeListPage />, { route: "/?name=a" });
    await screen.findByRole("cell", { name: "AWS" });
    await openMenu("属性「AWS」の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "名前を変更" }));

    fireEvent.input(screen.getByLabelText("属性「AWS」の新しい名前"), { target: { value: "GCP" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByRole("cell", { name: "GCP" })).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "属性「Azure」の操作" })).toHaveFocus(),
    );
  });

  it("削除は使用数を示して確認し、確定すると一覧から消して隣の行へフォーカスを移す", async () => {
    renderWithProviders(<AttributeListPage />);
    await screen.findByRole("cell", { name: "AWS" });
    await openMenu("属性「AWS」の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    const dialog = await screen.findByRole("dialog", {
      name: "属性「AWS」を削除してもよろしいですか？",
    });
    expect(dialog).toHaveTextContent("診断観点 2 件、テンプレート 1 件、ドメイン 0 件");
    fireEvent.click(within(dialog).getByRole("button", { name: "削除" }));
    await waitFor(() => expect(screen.queryByRole("cell", { name: "AWS" })).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "属性「GCP」の操作" })).toHaveFocus(),
    );
  });

  it("一括削除は選んだ属性の使用数を合計して示し、元に戻せないことを確かめてから削除する", async () => {
    renderWithProviders(<AttributeListPage />);
    await screen.findByRole("cell", { name: "AWS" });
    fireEvent.click(screen.getByRole("checkbox", { name: "このページをすべて選択" }));
    const bar = screen.getByRole("group", { name: "選択した属性の一括操作" });
    fireEvent.click(within(bar).getByRole("button", { name: "削除" }));

    const dialog = await screen.findByRole("dialog", {
      name: "属性「AWS」「GCP」を削除してもよろしいですか？",
    });
    expect(dialog).toHaveAccessibleDescription(
      "診断観点 3 件、テンプレート 1 件、ドメイン 4 件から外れます。 元に戻せません。",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "削除" }));
    await waitFor(() => expect(screen.queryByRole("cell", { name: "AWS" })).toBeNull());
    expect(screen.queryByRole("cell", { name: "GCP" })).toBeNull();
  });

  it("ページの最後の行を削除すると、同じページの前の行へフォーカスを移す", async () => {
    localStorage.setItem("riskarm:pageSize", "25");
    stored = Array.from({ length: 26 }, (_, i) => row(i + 10, `属性${String(i).padStart(2, "0")}`));
    renderWithProviders(<AttributeListPage />);
    await screen.findByRole("cell", { name: "属性24" });
    await openMenu("属性「属性24」の操作");
    fireEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    const dialog = await screen.findByRole("dialog", {
      name: "属性「属性24」を削除してもよろしいですか？",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "削除" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "属性「属性23」の操作" })).toHaveFocus(),
    );
  });
});
