// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { PerspectivePicker, type PerspectivePickerItem } from "./components/perspective-picker";

const ITEMS: PerspectivePickerItem[] = [
  { id: 1, label: "SQL インジェクション", category: "入力値の検証", attributeIds: [] },
  { id: 2, label: "XSS", category: "入力値の検証", attributeIds: [] },
  { id: 3, label: "プロンプトインジェクション", category: "LLM 連携", attributeIds: [9] },
  { id: 4, label: "CSRF", category: "セッション管理", attributeIds: [] },
];

let lastSelection: ReadonlySet<number> = new Set();

const Harness: React.FC<{ items?: PerspectivePickerItem[]; domainAttributeIds?: number[] }> = ({
  items = ITEMS,
  domainAttributeIds = [],
}) => {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  lastSelection = selected;
  return (
    <PerspectivePicker
      items={items}
      domainAttributeIds={domainAttributeIds}
      selected={selected}
      onChange={setSelected}
    />
  );
};

const categorySwitch = (category: string) =>
  screen.getByRole("button", { name: `${category}をすべて選択` });
const categoryButton = (category: string) =>
  screen.getByRole("button", { name: new RegExp(`^${category}\\d`) });
const search = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "診断観点を検索" }), {
    target: { value },
  });

describe("PerspectivePicker", () => {
  it("分類のトグルは全件の選択で ON、一部で mixed、0 件で OFF になり、ON 以外で押すと全件を選択、ON で押すと全件を解除する", () => {
    renderWithProviders(<Harness />);
    const toggle = categorySwitch("入力値の検証");
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(categoryButton("入力値の検証"));
    fireEvent.click(screen.getByRole("checkbox", { name: "XSS" }));
    expect(toggle).toHaveAttribute("aria-pressed", "mixed");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect([...lastSelection].sort()).toEqual([1, 2]);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(lastSelection.size).toBe(0);
  });

  it("分類の一覧は矢印キーで区分をまたいで移動して右に出し、→ で右の一覧へ移る", async () => {
    renderWithProviders(<Harness />);
    const first = categorySwitch("入力値の検証");
    expect(first).toHaveAttribute("tabindex", "0");
    first.focus();

    fireEvent.keyDown(first, { key: "ArrowDown" });
    const session = categorySwitch("セッション管理");
    await waitFor(() => expect(session).toHaveFocus());
    expect(screen.getByRole("checkbox", { name: "CSRF" })).toBeVisible();

    fireEvent.keyDown(session, { key: "ArrowDown" });
    const llm = categorySwitch("LLM 連携（ドメインの属性に該当しない）");
    await waitFor(() => expect(llm).toHaveFocus());
    expect(llm).toHaveAttribute("tabindex", "0");
    expect(first).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(llm, { key: "ArrowRight" });
    await waitFor(() =>
      expect(screen.getByRole("checkbox", { name: "プロンプトインジェクション" })).toHaveFocus(),
    );
  });

  it("分類の名前を押すと同じ行のトグルにフォーカスを移し、矢印キーで次の分類へ移れる", async () => {
    renderWithProviders(<Harness />);
    fireEvent.click(categoryButton("入力値の検証"));
    const first = categorySwitch("入力値の検証");
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() => expect(categorySwitch("セッション管理")).toHaveFocus());
  });

  it("右の一覧で ← を押すと、表示中の分類のトグルに戻る", async () => {
    renderWithProviders(<Harness />);
    fireEvent.click(categoryButton("セッション管理"));
    const csrf = screen.getByRole("checkbox", { name: "CSRF" });
    csrf.focus();

    fireEvent.keyDown(csrf, { key: "ArrowLeft" });
    await waitFor(() => expect(categorySwitch("セッション管理")).toHaveFocus());
  });

  it("ドメインの属性が変わって表示中の分類が別の区分に移っても、同じ分類を出し、右のフォーカスを保つ", () => {
    const { rerender } = renderWithProviders(<Harness />);
    fireEvent.click(categoryButton("LLM 連携（ドメインの属性に該当しない）"));
    const llm = screen.getByRole("checkbox", { name: "プロンプトインジェクション" });
    llm.focus();

    rerender(<Harness domainAttributeIds={[9]} />);
    expect(categoryButton("LLM 連携")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("checkbox", { name: "プロンプトインジェクション" })).toHaveFocus();
  });

  it("同じ分類が 2 つの区分に出るときは、該当しない区分のトグルと分類の名前に区分を含める", () => {
    renderWithProviders(
      <Harness
        items={[
          { id: 1, label: "既定の設定", category: "設定", attributeIds: [] },
          { id: 2, label: "LLM の設定", category: "設定", attributeIds: [9] },
        ]}
      />,
    );
    expect(categorySwitch("設定")).toBeVisible();
    expect(categorySwitch("設定（ドメインの属性に該当しない）")).toBeVisible();
    expect(categoryButton("設定（ドメインの属性に該当しない）")).toBeVisible();
  });

  it("別の区分の同じ分類を選ぶと右の一覧を先頭から出し、取り直しで区分が変わったときは位置を保つ", () => {
    const items = [
      { id: 1, label: "既定の設定", category: "設定", attributeIds: [] },
      { id: 2, label: "LLM の設定", category: "設定", attributeIds: [9] },
    ];
    const { rerender } = renderWithProviders(<Harness items={items} />);
    const list = () =>
      screen.getAllByRole("checkbox", { name: /の設定$/ })[0].closest("ul") as HTMLElement;

    list().scrollTop = 40;
    fireEvent.click(categoryButton("設定（ドメインの属性に該当しない）"));
    expect(list().scrollTop).toBe(0);

    list().scrollTop = 40;
    rerender(<Harness items={items} domainAttributeIds={[9]} />);
    expect(list().scrollTop).toBe(40);
  });

  it("分類を選ぶと右にその分類の診断観点を出し、該当しない分類は別の区分に出す", () => {
    renderWithProviders(<Harness />);
    const unmatched = screen.getByRole("group", { name: "ドメインの属性に該当しない分類" });
    fireEvent.click(
      within(unmatched).getByRole("button", { name: /^LLM 連携（ドメインの属性に該当しない）\d/ }),
    );
    expect(
      within(unmatched).getByRole("button", { name: /^LLM 連携（ドメインの属性に該当しない）\d/ }),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("checkbox", { name: "プロンプトインジェクション" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "XSS" })).toBeNull();
  });

  it("検索すると分類の一覧には一致する分類だけを一致数とともに出し、右には一致する診断観点だけを出す", () => {
    renderWithProviders(<Harness />);
    search("xss");
    expect(
      screen
        .getAllByRole("button", { name: /をすべて選択$/ })
        .map((toggle) => toggle.getAttribute("aria-label")),
    ).toEqual(["入力値の検証をすべて選択"]);
    expect(categoryButton("入力値の検証")).toHaveTextContent("0 / 1");
    expect(screen.getByRole("checkbox", { name: "XSS" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "SQL インジェクション" })).toBeNull();
  });

  it("すべての選択は検索に一致する「該当する」区分の診断観点を対象にする", () => {
    renderWithProviders(<Harness />);
    const all = screen.getByRole("checkbox", { name: "すべての診断観点" });
    fireEvent.click(all);
    expect([...lastSelection].sort()).toEqual([1, 2, 4]);

    fireEvent.click(all);
    search("xss");
    fireEvent.click(all);
    expect([...lastSelection]).toEqual([2]);
  });
});
