// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConfirm, renderWithProviders } from "../../test/test-utils";
import * as domainApi from "./api";
import { DomainBulkAddPage } from "./pages/domain-bulk-add-page";

vi.mock("./api", () => ({
  fetchDomainOptionsApi: vi.fn(),
  bulkCreateDomainsApi: vi.fn(),
}));

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/domains/bulk-add" element={<DomainBulkAddPage />} />
    </Routes>,
    { route: "/domains/bulk-add" },
  );
}

async function loadCsv(csv: string) {
  fireEvent.change(await screen.findByLabelText("貼り付け"), { target: { value: csv } });
  fireEvent.click(screen.getByRole("button", { name: "読み込む" }));
  return screen.findByRole("table", { name: "インポートのプレビュー" });
}

const rowOf = (table: HTMLElement, text: string) =>
  within(table)
    .getAllByRole("row")
    .find((row) => within(row).queryByDisplayValue(text)) as HTMLElement;

describe("DomainBulkAddPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("riskarm_token", "dummy-token");
    vi.mocked(domainApi.fetchDomainOptionsApi).mockResolvedValue([
      { id: 1, label: "既存", url: "https://existing.example.com" },
    ]);
    vi.mocked(domainApi.bulkCreateDomainsApi).mockResolvedValue({ created: 2 });
  });

  it("新規・重複・エラーを判定し、既定では新規だけを選び、エラーを直すと選んで登録できる", async () => {
    renderPage();
    const table = await loadCsv(`name,url,start_date
new-a,https://a.example.com,
other,existing.example.com,
new-a,https://a2.example.com,
bad,ftp://bad.example.com,`);

    const row = (name: string, url: string) => {
      const found = within(table)
        .getAllByRole("row")
        .find(
          (r) => within(r).queryByDisplayValue(name) && within(r).queryByDisplayValue(url),
        ) as HTMLElement;
      return found;
    };
    expect(within(row("new-a", "https://a.example.com")).getByText("新規")).toBeInTheDocument();
    // 正規化した URL が既存と同じ
    expect(
      within(row("other", "existing.example.com")).getByText("登録済みと重複"),
    ).toBeInTheDocument();
    expect(
      within(row("new-a", "https://a2.example.com")).getByText("データ内で重複"),
    ).toBeInTheDocument();
    const badRow = row("bad", "ftp://bad.example.com");
    expect(
      within(badRow).getByText("URL は http:// または https:// で入力してください"),
    ).toBeInTheDocument();
    expect(within(badRow).getByRole("checkbox", { name: /を選択$/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    expect(screen.getByRole("radio", { name: /エラー\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /重複\s*2/ })).toBeInTheDocument();

    fireEvent.change(within(badRow).getByRole("textbox", { name: /URL/ }), {
      target: { value: "https://bad.example.com" },
    });
    expect(within(badRow).getByText("新規")).toBeInTheDocument();
    expect(within(badRow).getByRole("checkbox", { name: /を選択$/ })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "2件を登録" }));

    await waitFor(() => expect(domainApi.bulkCreateDomainsApi).toHaveBeenCalled());
    expect(vi.mocked(domainApi.bulkCreateDomainsApi).mock.calls[0][0]).toEqual([
      expect.objectContaining({ name: "new-a", url: "https://a.example.com/" }),
      expect.objectContaining({ name: "bad", url: "https://bad.example.com/" }),
    ]);
    const result = await screen.findByRole("region", { name: "インポートの結果" });
    expect(result).toHaveTextContent(/登録\s*2件/);
    expect(result).toHaveTextContent(/選択外\s*2件/);
    expect(within(result).getByRole("link", { name: "ドメインへ" })).toHaveAttribute(
      "href",
      "/domains",
    );
  });

  it("エラーを直した結果が前の行と重なれば選ばず、前の行を変えて重複が解けた行は選ぶ", async () => {
    renderPage();
    const table = await loadCsv("name,url\nfirst,\nsecond,ftp://x");
    const second = rowOf(table, "second");
    fireEvent.change(within(second).getByRole("textbox", { name: /ドメイン名/ }), {
      target: { value: "first" },
    });
    fireEvent.change(within(second).getByRole("textbox", { name: /URL/ }), {
      target: { value: "" },
    });
    expect(within(second).getByText("データ内で重複")).toBeInTheDocument();
    expect(within(second).getByRole("checkbox", { name: /を選択$/ })).not.toBeChecked();

    const first = within(table).getAllByRole("row")[1] as HTMLElement;
    fireEvent.change(within(first).getByRole("textbox", { name: /ドメイン名/ }), {
      target: { value: "renamed" },
    });
    expect(within(second).getByText("新規")).toBeInTheDocument();
    expect(within(second).getByRole("checkbox", { name: /を選択$/ })).toBeChecked();
  });

  it("セルを続けて編集しても入力欄が作り直されない", async () => {
    renderPage();
    const table = await loadCsv("name\na");
    const input = within(rowOf(table, "a")).getByRole("textbox", { name: /ドメイン名/ });
    input.focus();
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.change(input, { target: { value: "abc" } });
    expect(input).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveValue("abc");
  });

  it("選択のチェックボックスは行番号と名前で呼べる。編集後にリンクで離れるときは確認する", async () => {
    renderPage();
    const table = await loadCsv("name\nalpha");
    expect(within(table).getByRole("checkbox", { name: "1件目 alpha を選択" })).toBeChecked();

    fireEvent.change(within(rowOf(table, "alpha")).getByRole("textbox", { name: /ドメイン名/ }), {
      target: { value: "beta" },
    });
    fireEvent.click(screen.getByRole("link", { name: "ドメイン" }));
    await answerConfirm("プレビューで編集した内容を破棄してもよろしいですか？", "cancel");
    expect(screen.getByRole("table", { name: "インポートのプレビュー" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/domains/bulk-add");
  });

  it("登録済みと重複する行も選べば登録できる", async () => {
    renderPage();
    const table = await loadCsv("name\n既存");
    const checkbox = within(rowOf(table, "既存")).getByRole("checkbox", { name: /を選択$/ });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole("button", { name: "1件を登録" }));
    await waitFor(() =>
      expect(domainApi.bulkCreateDomainsApi).toHaveBeenCalledWith([
        expect.objectContaining({ name: "既存" }),
      ]),
    );
  });

  it("TSV の知らない見出しは列を割り当ててインポートできる", async () => {
    renderPage();
    const table = await loadCsv("ホスト名\tURL\nportal\thttps://portal.example.com");
    expect(
      within(rowOf(table, "https://portal.example.com")).getByText("エラー"),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "ホスト名" }), {
      target: { value: "name" },
    });
    await waitFor(() =>
      expect(within(rowOf(table, "portal")).getByText("新規")).toBeInTheDocument(),
    );
  });

  it("登録に失敗したらプレビューを残す", async () => {
    vi.mocked(domainApi.bulkCreateDomainsApi).mockRejectedValue(new Error("サーバーエラー"));
    renderPage();
    await loadCsv("name\nfail.example.com");
    fireEvent.click(screen.getByRole("button", { name: "1件を登録" }));
    await waitFor(() => expect(domainApi.bulkCreateDomainsApi).toHaveBeenCalled());
    expect(screen.getByRole("table", { name: "インポートのプレビュー" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "インポートの結果" })).not.toBeInTheDocument();
  });
});
