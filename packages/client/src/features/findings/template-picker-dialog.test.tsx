// @vitest-environment jsdom
import type { DomainResponse, TemplateOption } from "@riskarm/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TemplateFields } from "../../shared/components/finding-content/template-fields";
import { renderWithProviders } from "../../test/test-utils";
import { fetchDomainApi } from "../domains/api";
import { fetchPerspectiveOptionsApi } from "../perspectives/api";
import { fetchTemplateApi, type Template } from "../templates/api";
import {
  sortTemplates,
  TemplatePickerDialog,
  templateDisplayTitle,
} from "./components/template-picker-dialog";

vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));
vi.mock("../templates/api", () => ({ fetchTemplateApi: vi.fn() }));
vi.mock("../perspectives/api", () => ({
  fetchPerspectiveOptionsApi: vi.fn().mockResolvedValue([]),
}));

const template = (id: number, label: string, category: string, attributeIds: number[]) =>
  ({ id, label, category, attributeIds, riskLevel: "中", notFound: false }) as TemplateOption;

const TEMPLATES = [
  template(1, "LLM のテンプレート", "LLM", [5]),
  template(2, "総当たり", "認証", []),
  template(3, "GraphQL のテンプレート", "API", [7]),
];

const BLANK_WITH_TITLE: TemplateFields = {
  title: "入力済みの題名",
  notFound: false,
  severity: "その他",
  feasibility: "不可",
  severityReason: "",
  feasibilityReason: "",
  description: "",
  reproductionSteps: [{ value: "" }],
  solutions: "",
  otherRemarks: "",
  references: [],
};

describe("TemplatePickerDialog", () => {
  const LLM_TEMPLATE = {
    ...BLANK_WITH_TITLE,
    id: 1,
    title: "LLM のテンプレート",
    description: "説明文",
    reproductionSteps: [],
    references: [],
  } as unknown as Template;

  const renderAndSelect = async (currentValues: TemplateFields) => {
    vi.mocked(fetchDomainApi).mockResolvedValue({ id: 1, attributeIds: [5] } as never);
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={currentValues}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("option", { name: /LLM のテンプレート/ }));
  };

  const insertedFieldTexts = async () =>
    within(await screen.findByRole("list", { name: /項目を挿入/ }))
      .getAllByRole("listitem")
      .map((item) => item.textContent);

  it("選ぶと値が入る項目を挿入のボタンの説明に含め、入力済みの値を置き換える項目に上書きを示す", async () => {
    vi.mocked(fetchTemplateApi).mockResolvedValue(LLM_TEMPLATE);
    await renderAndSelect(BLANK_WITH_TITLE);

    expect(await insertedFieldTexts()).toEqual(["タイトル（上書き）", "説明"]);
    const list = screen.getByRole("list", { name: /項目を挿入/ });
    expect(
      screen.getByRole("button", { name: "挿入" }).getAttribute("aria-describedby")?.split(" "),
    ).toContain(list.id);
  });

  it("テンプレートの内容を取得できなければ、再試行で取り直す", async () => {
    vi.mocked(fetchTemplateApi)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue(LLM_TEMPLATE);
    await renderAndSelect(BLANK_WITH_TITLE);

    const retry = await screen.findByRole("button", { name: "再試行" });
    // 押したボタンにフォーカスがある（jsdom の click はフォーカスを移さない）
    retry.focus();
    fireEvent.click(retry);
    expect(await insertedFieldTexts()).toEqual(["タイトル（上書き）", "説明"]);
    await waitFor(() => expect(screen.getByRole("button", { name: "挿入" })).toHaveFocus());
  });

  it("ドメインを取得してから、該当する分類の先頭を右に出す", async () => {
    let resolveDomain: (domain: DomainResponse) => void = () => {};
    vi.mocked(fetchDomainApi).mockReturnValue(
      new Promise((resolve) => {
        resolveDomain = resolve;
      }),
    );
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={BLANK_WITH_TITLE}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.queryByRole("option", { name: /総当たり/ })).toBeNull();
    await act(async () => resolveDomain({ id: 1, attributeIds: [5] } as DomainResponse));

    expect(await screen.findByRole("button", { name: /^LLM/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    const unmatched = screen.getByRole("group", { name: "ドメインの属性に該当しない分類" });
    expect(within(unmatched).getByRole("button", { name: /^API/ })).toHaveTextContent("1件");
    // 分類の並びには、そのドメインに固有の診断観点の分類も使う
    expect(fetchPerspectiveOptionsApi).toHaveBeenCalledWith(1);
  });

  it("行を押すと選択になり、挿入のボタン・Enter・ダブルクリックで挿入する", async () => {
    vi.mocked(fetchDomainApi).mockResolvedValue({ id: 1, attributeIds: [5] } as never);
    const onSelect = vi.fn();
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={BLANK_WITH_TITLE}
        onSelect={onSelect}
        onClose={() => {}}
      />,
    );
    const insert = screen.getByRole("button", { name: "挿入" });
    fireEvent.click(insert);
    expect(insert).toHaveAttribute("aria-disabled", "true");
    expect(onSelect).not.toHaveBeenCalled();

    const row = await screen.findByRole("option", { name: /LLM のテンプレート/ });
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-selected", "true");
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(insert);
    expect(onSelect).toHaveBeenLastCalledWith(1);

    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.doubleClick(row);
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it("名前の並び順では表示する題名を数字の大小も含めて比べ、リスクの並び順では未検出をどちらの向きでも末尾に置く", () => {
    const item = (id: number, label: string, riskLevel: string, notFound = false) =>
      ({ id, label, riskLevel, notFound }) as TemplateOption;
    const items = [
      item(1, "{機能名}における 項目10", "低"),
      item(2, "項目9", "緊急"),
      item(3, "項目1", "緊急", true),
      item(4, "項目2", "中"),
    ];
    const ids = (sort: Parameters<typeof sortTemplates>[1]) =>
      sortTemplates(items, sort).map((t) => t.id);
    expect(ids("name-asc")).toEqual([3, 4, 2, 1]);
    expect(ids("name-desc")).toEqual([1, 2, 4, 3]);
    expect(ids("risk-desc")).toEqual([2, 4, 1, 3]);
    expect(ids("risk-asc")).toEqual([1, 4, 2, 3]);
  });

  it("分類の名前は ↑↓ で区分をまたいで移動し、→ で右のテンプレートの行へ移る", async () => {
    vi.mocked(fetchDomainApi).mockResolvedValue({ id: 1, attributeIds: [5] } as never);
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={BLANK_WITH_TITLE}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    const llm = await screen.findByRole("button", { name: /^LLM/ });
    llm.focus();
    fireEvent.keyDown(llm, { key: "ArrowDown" });
    const auth = screen.getByRole("button", { name: /^認証/ });
    await waitFor(() => expect(auth).toHaveFocus());
    fireEvent.keyDown(auth, { key: "ArrowDown" });
    const api = screen.getByRole("button", { name: /^API/ });
    await waitFor(() => expect(api).toHaveFocus());
    fireEvent.keyDown(api, { key: "ArrowUp" });
    await waitFor(() => expect(auth).toHaveFocus());

    fireEvent.keyDown(auth, { key: "ArrowRight" });
    await waitFor(() => expect(screen.getByRole("option", { name: /総当たり/ })).toHaveFocus());
  });

  it("検索すると分類の一覧が一致する分類に限定され、右には一致するテンプレートだけを出す", async () => {
    vi.mocked(fetchDomainApi).mockResolvedValue({ id: 1, attributeIds: [] } as never);
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={BLANK_WITH_TITLE}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.change(await screen.findByRole("searchbox", { name: "テンプレートを検索" }), {
      target: { value: "graphql" },
    });
    expect(await screen.findByRole("button", { name: /^API/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.queryByRole("button", { name: /^LLM/ })).toBeNull();
    expect(screen.getByRole("option", { name: /GraphQL のテンプレート/ })).toBeVisible();
  });

  it("ドメインを取得できなければ、エラーと再試行のボタンを出し、区分を分けずにテンプレートを出す", async () => {
    vi.mocked(fetchDomainApi).mockRejectedValue(new Error("network"));
    renderWithProviders(
      <TemplatePickerDialog
        domainId={1}
        templates={TEMPLATES}
        currentValues={BLANK_WITH_TITLE}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByRole("button", { name: "再試行" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "ドメインの属性に該当しない分類" })).toBeNull();
    expect(screen.getByRole("button", { name: /^API/ })).toBeVisible();
  });

  it("表示する題名は先頭の「{機能名}における」を除く", () => {
    expect(templateDisplayTitle("{機能名}における SQL インジェクション")).toBe(
      "SQL インジェクション",
    );
    expect(templateDisplayTitle("{機能名}の情報漏えい")).toBe("{機能名}の情報漏えい");
  });
});
