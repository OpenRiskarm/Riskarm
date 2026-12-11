// @vitest-environment jsdom
import { DEFAULT_REPORT_SECTIONS, REPORT_CONFIG_LIMITS } from "@riskarm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api/client";
import { renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import * as domainApi from "../domains/api";
import * as reportsApi from "./api";
import { ReportSettingsPage } from "./pages/report-settings-page";

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("../domains/api", () => ({ fetchDomainApi: vi.fn() }));

vi.mock("./api", () => ({
  fetchReportConfigApi: vi.fn(),
  updateReportConfigApi: vi.fn(),
}));

vi.mock("../../shared/components/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const config = {
  layout: "standard" as const,
  author: null,
  sections: DEFAULT_REPORT_SECTIONS,
  defaultAuthor: "株式会社サンプル",
  version: 3,
};

function renderPage() {
  localStorage.setItem("riskarm_token", "member-token");
  vi.mocked(authApi.checkAuthApi).mockResolvedValue({
    user: { id: 1, username: "member", isAdmin: false },
  });
  vi.mocked(domainApi.fetchDomainApi).mockResolvedValue({
    id: 10,
    name: "Example Domain",
  } as Awaited<ReturnType<typeof domainApi.fetchDomainApi>>);
  vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue(config);
  vi.mocked(reportsApi.updateReportConfigApi).mockImplementation(async (_id, input) => ({
    ...config,
    ...input,
    author: input.author || null,
    version: input.version + 1,
  }));
  return renderWithProviders(
    <Routes>
      <Route path="/domains/:id/report/settings" element={<ReportSettingsPage />} />
    </Routes>,
    { route: "/domains/10/report/settings" },
  );
}

describe("ReportSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("文章を追加して並べ替え、付録を外し、レイアウトと作成者を保存する", async () => {
    renderPage();

    const author = await screen.findByLabelText("表紙の作成者");
    expect(author).toHaveAttribute("placeholder", "株式会社サンプル");
    fireEvent.click(screen.getByRole("radio", { name: "表紙付き" }));
    fireEvent.change(author, { target: { value: "診断 太郎" } });

    fireEvent.click(screen.getByRole("button", { name: "文章を追加" }));
    fireEvent.change(screen.getByLabelText("題名"), { target: { value: "はじめに" } });
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: "文章 はじめに を上へ移動" }));
    }
    fireEvent.click(screen.getByRole("checkbox", { name: "付録を含める" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "遷移フローを含める" }));

    const sections = screen.getByRole("list", { name: "構成" });
    expect(
      within(sections)
        .getAllByRole("listitem")
        .map((item) => item.dataset.sectionKind),
    ).toEqual(["text", "summary", "findings", "appendix"]);

    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));

    await waitFor(() =>
      expect(reportsApi.updateReportConfigApi).toHaveBeenCalledWith(10, {
        layout: "cover",
        author: "診断 太郎",
        sections: [
          { kind: "text", title: "はじめに", body: "", pageBreakBefore: true },
          { kind: "summary" },
          { kind: "findings" },
          { kind: "appendix", enabled: false, flows: true },
        ],
        version: 3,
      }),
    );
  });

  it("続けて保存すると、保存した後の version を送る", async () => {
    renderPage();
    const author = await screen.findByLabelText("表紙の作成者");
    fireEvent.change(author, { target: { value: "診断 太郎" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() => expect(reportsApi.updateReportConfigApi).toHaveBeenCalledTimes(1));
    fireEvent.change(author, { target: { value: "診断 花子" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() => expect(reportsApi.updateReportConfigApi).toHaveBeenCalledTimes(2));
    expect(
      vi.mocked(reportsApi.updateReportConfigApi).mock.calls.map(([, input]) => input.version),
    ).toEqual([3, 4]);
  });

  it("version の競合では入力を残して知らせ、上書き保存では取り直した version を送る", async () => {
    renderPage();
    vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue({
      ...config,
      author: "他のユーザー",
      version: 4,
    });
    vi.mocked(reportsApi.updateReportConfigApi).mockRejectedValueOnce(
      new ApiError(409, { code: "version" }, "取得した後に内容が更新されています。"),
    );
    const author = await screen.findByLabelText("表紙の作成者");
    fireEvent.change(author, { target: { value: "診断 太郎" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("他のユーザーが先に更新しました");
    expect(author).toHaveValue("診断 太郎");
    fireEvent.click(await screen.findByRole("button", { name: "上書き保存" }));
    await waitFor(() =>
      expect(reportsApi.updateReportConfigApi).toHaveBeenLastCalledWith(
        10,
        expect.objectContaining({ author: "診断 太郎", version: 4 }),
      ),
    );
  });

  it.each([
    [
      "未保存の変更があれば入力を残し、読み込んだときの version を送る",
      "診断 太郎",
      3,
      "診断 太郎",
    ],
    ["未保存の変更が無ければ新しい設定を表示し、その version を送る", null, 4, "他のユーザー"],
  ])("再取得で新しい設定が届いたとき、%s", async (_, typed, sentVersion, shown) => {
    const { queryClient } = renderPage();
    const author = await screen.findByLabelText("表紙の作成者");
    if (typed) fireEvent.change(author, { target: { value: typed } });
    vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue({
      ...config,
      author: "他のユーザー",
      version: 4,
    });
    await queryClient.refetchQueries();
    await waitFor(() => expect(author).toHaveValue(shown));

    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() =>
      expect(reportsApi.updateReportConfigApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ author: shown, version: sentVersion }),
      ),
    );
  });

  it("競合の後に最新の設定を取得できなければ、理由を示して入力を残す", async () => {
    renderPage();
    const author = await screen.findByLabelText("表紙の作成者");
    vi.mocked(reportsApi.fetchReportConfigApi).mockRejectedValue(new Error("通信が切れました"));
    vi.mocked(reportsApi.updateReportConfigApi).mockRejectedValueOnce(
      new ApiError(409, { code: "version" }, "取得した後に内容が更新されています。"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    fireEvent.change(author, { target: { value: "診断 太郎" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("通信が切れました");
    expect(author).toHaveValue("診断 太郎");
    expect(screen.queryByRole("button", { name: "最新の内容を読み込む" })).not.toBeInTheDocument();
  });

  it("「最新の内容を読み込む」で取り直した設定をフォームに戻す", async () => {
    renderPage();
    vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue({
      ...config,
      author: "他のユーザー",
      version: 4,
    });
    vi.mocked(reportsApi.updateReportConfigApi).mockRejectedValueOnce(
      new ApiError(409, { code: "version" }, "取得した後に内容が更新されています。"),
    );
    const author = await screen.findByLabelText("表紙の作成者");
    fireEvent.change(author, { target: { value: "診断 太郎" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));

    fireEvent.click(await screen.findByRole("button", { name: "最新の内容を読み込む" }));
    expect(author).toHaveValue("他のユーザー");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定を保存" })).toBeInTheDocument();
  });

  it("作成者を空にすると未設定（システム設定の作成者を使う）として保存する", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "設定を保存" }));
    await waitFor(() =>
      expect(reportsApi.updateReportConfigApi).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ author: null }),
      ),
    );
  });

  it("作成者の誤りを欄を離れた時点で示す", async () => {
    renderPage();
    const author = await screen.findByLabelText("表紙の作成者");
    fireEvent.change(author, { target: { value: "a".repeat(REPORT_CONFIG_LIMITS.author + 1) } });
    expect(author).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.blur(author);
    await waitFor(() => expect(author).toHaveAttribute("aria-invalid", "true"));
  });

  it("保存していない変更があるときだけ、画面を離れる前に確認する", async () => {
    renderPage();
    const crumbs = within(await screen.findByRole("navigation", { name: "パンくずリスト" }));
    const back = crumbs.getByRole("link", { name: "報告書のプレビュー" });
    fireEvent.change(screen.getByLabelText("表紙の作成者"), { target: { value: "診断 太郎" } });
    fireEvent.click(back);
    expect(await screen.findByRole("dialog")).toHaveTextContent("保存していない入力");
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("表紙の作成者"), { target: { value: "" } });
    fireEvent.click(back);
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "報告書の設定" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
