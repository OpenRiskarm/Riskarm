import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { answerConfirm } from "../../test/test-utils";
import { FormDraftScope } from "../hooks/use-form-draft";
import { FormCancelLink } from "./form-cancel-link";
import { UiProvider } from "./ui-provider";

const renderForm = (unsaved: boolean, draftKey?: string, pending?: boolean) =>
  render(
    <MemoryRouter initialEntries={["/items/new"]}>
      <FormDraftScope.Provider value="1">
        <UiProvider>
          <Routes>
            <Route
              path="/items/new"
              element={
                <FormCancelLink
                  to="/items"
                  unsaved={unsaved}
                  draftKey={draftKey}
                  pending={pending}
                />
              }
            />
            <Route path="/items" element={<p>一覧</p>} />
          </Routes>
        </UiProvider>
      </FormDraftScope.Provider>
    </MemoryRouter>,
  );

// use-form-draft がユーザー 1 の draftKey "item:new" の下書きを置く場所
const DRAFT_STORAGE_KEY = "riskarm:draft:v3:1:item:new";

afterEach(() => localStorage.clear());

describe("FormCancelLink", () => {
  it("入力が無ければ確かめずに戻り先へ移る", async () => {
    renderForm(false);
    fireEvent.click(screen.getByRole("link", { name: "キャンセル" }));
    expect(await screen.findByText("一覧")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("入力があれば確かめ、やめたら留まり、破棄したら下書きを消して移る", async () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, "{}");
    renderForm(true, "item:new");

    fireEvent.click(screen.getByRole("link", { name: "キャンセル" }));
    await answerConfirm(/保存していない入力/, "cancel");
    expect(screen.queryByText("一覧")).not.toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).not.toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "キャンセル" }));
    await answerConfirm(/保存していない入力/, "confirm");
    expect(await screen.findByText("一覧")).toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("保存の通信中は押せず、確かめずに留まり下書きを残す", () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, "{}");
    renderForm(true, "item:new", true);

    const link = screen.getByRole("link", { name: "キャンセル" });
    expect(link).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(link);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("一覧")).not.toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).not.toBeNull();
  });
});
