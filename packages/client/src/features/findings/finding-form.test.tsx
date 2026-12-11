// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { REFERENCES_MAX } from "@riskarm/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadAttachmentApi } from "../../shared/api/attachments";
import { ApiError } from "../../shared/api/client";
import { templateReplacedFields } from "../../shared/components/finding-content/template-fields";
import { answerConfirm, renderWithProviders } from "../../test/test-utils";
import * as authzApi from "../authz/api";
import * as endpointApi from "../endpoints/api";
import * as reportsApi from "../reports/api";
import * as templateApi from "../templates/api";
import type * as findingApi from "./api";
import { FindingForm } from "./components/finding-form";

vi.mock("../../shared/api/attachments", () => ({ uploadAttachmentApi: vi.fn() }));

vi.mock("../domains/api", () => ({
  fetchDomainApi: vi
    .fn()
    .mockResolvedValue({ id: 1, url: "https://example.com/app", attributeIds: [] }),
}));

vi.mock("../endpoints/api", () => ({
  fetchEndpointOptionsApi: vi.fn().mockResolvedValue([]),
  createEndpointApi: vi.fn(),
}));

vi.mock("../flows/api", () => ({ fetchFlowsApi: vi.fn().mockResolvedValue([]) }));

const reportSections = (flows: boolean) => [
  { kind: "summary" as const },
  { kind: "findings" as const },
  { kind: "appendix" as const, enabled: true, flows },
];
vi.mock("../reports/api", () => ({ fetchReportConfigApi: vi.fn() }));
beforeEach(() => {
  vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue({
    layout: "standard",
    author: null,
    defaultAuthor: "",
    sections: reportSections(false),
    version: 1,
  });
});

vi.mock("../authz/api", () => ({
  fetchRolesApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("../perspectives/api", () => ({
  fetchPerspectiveOptionsApi: vi.fn().mockResolvedValue([]),
}));

vi.mock("../templates/api", () => ({
  fetchTemplatesApi: vi.fn().mockResolvedValue([]),
  fetchTemplateOptionsApi: vi.fn().mockResolvedValue([]),
  fetchTemplateApi: vi.fn(),
}));

/** 「テンプレートから挿入」のダイアログを開いてテンプレートを選ぶ */
async function chooseTemplate(name: string | RegExp) {
  fireEvent.click(await screen.findByRole("button", { name: "テンプレートから挿入" }));
  const dialog = await screen.findByRole("dialog", { name: "テンプレートから挿入" });
  fireEvent.click(await within(dialog).findByRole("option", { name }));
  fireEvent.click(within(dialog).getByRole("button", { name: "挿入" }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

const riskCell = (severity: string, feasibility: string) =>
  screen.getByRole("radio", { name: new RegExp(`^被害度 ${severity}・実現度 ${feasibility}（`) });
const riskLevel = () =>
  within(screen.getByRole("group", { name: "被害度と実現度" })).getByRole("definition");
const riskSelect = (label: "被害度" | "実現度") => screen.getByRole("combobox", { name: label });

describe("FindingForm", () => {
  it("renders form fields with default values", () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);

    expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    expect(screen.getByLabelText("発見されなかった脆弱性として扱う")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "被害度と実現度" })).toBeInTheDocument();
    expect(riskLevel()).toHaveTextContent("その他");
  });

  it("節を見出しで区切り、未検出の指定はリスク評価の節の先頭に置く", () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);

    const riskSection = screen.getByRole("region", { name: "リスク評価" });
    const [firstControl] = within(riskSection).getAllByRole("checkbox");
    expect(firstControl).toHaveAccessibleName("発見されなかった脆弱性として扱う");
  });

  it("マトリクスのセルを選ぶと被害度と実現度の選択欄と危険度も変わり、選択欄を変えるとマトリクスのセルも変わる", () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);

    fireEvent.click(riskCell("高", "中"));
    expect(riskCell("高", "中")).toBeChecked();
    expect(riskSelect("被害度")).toHaveValue("高");
    expect(riskSelect("実現度")).toHaveValue("中");
    expect(riskLevel()).toHaveTextContent("高");

    fireEvent.change(riskSelect("実現度"), { target: { value: "高" } });
    expect(riskCell("高", "中")).not.toBeChecked();
    expect(riskCell("高", "高")).toBeChecked();
    expect(riskLevel()).toHaveTextContent("緊急");
  });

  it("マトリクスでは上下の矢印キーで実現度を、左右で被害度を変える", () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    const cell = (severity: string, feasibility: string, level: string) =>
      screen.getByRole("radio", {
        name: `被害度 ${severity}・実現度 ${feasibility}（危険度 ${level}）`,
      });

    fireEvent.click(cell("高", "中", "高"));
    fireEvent.keyDown(cell("高", "中", "高"), { key: "ArrowDown" });
    expect(cell("高", "低", "中")).toBeChecked();
    expect(cell("高", "低", "中")).toHaveFocus();
    fireEvent.keyDown(cell("高", "低", "中"), { key: "ArrowRight" });
    expect(cell("中", "低", "低")).toBeChecked();
    expect(riskSelect("被害度")).toHaveValue("中");
    expect(riskSelect("実現度")).toHaveValue("低");
  });

  it("タイトルに穴埋めの記号が残っていると警告を出す", async () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    const title = screen.getByLabelText("タイトル");
    const message =
      "テンプレートの穴埋めの記号が残っています。記号を実際の内容に書き換えてください";

    for (const leftover of ["{機能名}におけるXSS", "{{対象}}のXSS"]) {
      fireEvent.change(title, { target: { value: leftover } });
      await waitFor(() => expect(title).toHaveAccessibleDescription(message));
    }

    for (const done of ["検索機能におけるXSS", "{{7*7}}によるSSTI"]) {
      fireEvent.change(title, { target: { value: done } });
      await waitFor(() => expect(title).not.toHaveAccessibleDescription(message));
    }
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it("未検出では評価と対策方法を隠し、入力済みの値は送る", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(
      <FindingForm
        cancelTo="/findings"
        domainId={1}
        onSubmit={handleSubmit}
        defaults={{ title: "XSS", solutions: "エスケープ" }}
      />,
    );

    const checkbox = screen.getByLabelText("発見されなかった脆弱性として扱う");
    fireEvent.click(checkbox);

    expect(checkbox).toBeChecked();
    // Markdown 欄の表示の切り替えも radio なので、マトリクスの group で確かめる
    expect(screen.queryByRole("group", { name: "被害度と実現度" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "対策方法" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(handleSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ notFound: true, solutions: "エスケープ" }),
        expect.anything(),
      ),
    );
  });

  describe("発生箇所", () => {
    const option = (id: number, method: string, path: string) => ({
      id,
      method,
      origin: "",
      path,
      split: false,
      // サーバーが空のオリジンをドメインの URL で補った表示名
      label: `${method} https://example.com${path}`,
    });
    const endpointButton = (row: number) =>
      screen.getByRole("button", { name: new RegExp(`^発生箇所 ${row} エンドポイント`) });
    const savedFinding = {
      id: 9,
      domainId: 1,
      title: "既存",
      version: 3,
      notFound: false,
      severity: "その他",
      feasibility: "不可",
      severityReason: "",
      feasibilityReason: "",
      description: "",
      reproductionSteps: [],
      solutions: "",
      otherRemarks: "",
      references: [],
      testItems: [],
      flows: [],
      assignedUserId: null,
      reviewerUserId: null,
      status: "NOT_STARTED",
      riskLevel: "その他",
      createdAt: "",
      updatedAt: "",
      deleted: false,
      deletedAt: null,
      locations: [
        // 削除済みのエンドポイント。選択肢には無いが、保存済みの行には表示を残す
        {
          endpointId: 7,
          method: "GET",
          origin: "https://example.com",
          path: "/old",
          parameter: "id",
          // 削除済みのロール。エンドポイントと同じく、保存済みの行には表示を残す
          role: { id: 6, name: "旧ロール", target: "OWN" },
        },
      ],
    } as findingApi.Finding;

    beforeEach(() => {
      vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
        option(1, "GET", "/search"),
        option(2, "POST", "/login"),
      ]);
      vi.mocked(authzApi.fetchRolesApi).mockResolvedValue([
        { id: 5, name: "一般利用者", sortOrder: 0 },
      ]);
    });

    const chooseEndpoint = async (row: number, label: string) => {
      fireEvent.click(endpointButton(row));
      fireEvent.click(await screen.findByRole("option", { name: label }));
      // 閉じた一覧はフォーカスを欄へ遅れて（setTimeout で）戻す。戻る前に次の一覧を開くと、その一覧が閉じる
      await waitFor(() => expect(endpointButton(row)).toHaveFocus());
    };

    it("選んだエンドポイントとパラメータを並び順で送り、両方空の行は送らない", async () => {
      const handleSubmit = vi.fn().mockResolvedValue(undefined);
      renderWithProviders(
        <FindingForm
          domainId={1}
          cancelTo="/findings"
          initialData={savedFinding}
          onSubmit={handleSubmit}
        />,
      );
      expect(endpointButton(1)).toHaveTextContent("GET https://example.com/old（削除済み）");
      fireEvent.click(screen.getByRole("button", { name: "発生箇所を追加" }));
      await chooseEndpoint(2, "POST https://example.com/login");
      fireEvent.change(screen.getByLabelText("発生箇所 2 パラメータ"), {
        target: { value: " password " },
      });
      expect(screen.getByLabelText("発生箇所 1 ロール")).toHaveDisplayValue("旧ロール（削除済み）");
      await within(screen.getByLabelText("発生箇所 2 ロール")).findByRole("option", {
        name: "一般利用者",
      });
      fireEvent.change(screen.getByLabelText("発生箇所 2 ロール"), { target: { value: "5" } });
      fireEvent.click(screen.getByRole("button", { name: "発生箇所 2 を上へ移動" }));
      fireEvent.click(screen.getByRole("button", { name: "発生箇所を追加" }));

      fireEvent.click(screen.getByRole("button", { name: "保存" }));

      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
      expect(handleSubmit.mock.calls[0]?.[0].locations).toEqual([
        { endpointId: 2, parameter: "password", roleId: 5, target: "OWN" },
        { endpointId: 7, parameter: "id", roleId: 6, target: "OWN" },
      ]);
    });

    it("パラメータだけの行はエンドポイントを求め、送信しない", async () => {
      const handleSubmit = vi.fn();
      renderWithProviders(
        <FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />,
      );
      fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });
      fireEvent.change(screen.getByLabelText("発生箇所 1 パラメータ"), { target: { value: "q" } });

      fireEvent.click(screen.getByRole("button", { name: "保存" }));

      expect(await screen.findByText("エンドポイントを選択してください")).toBeInTheDocument();
      expect(handleSubmit).not.toHaveBeenCalled();
    });

    it("ロールだけの行もエンドポイントを求め、送信しない", async () => {
      const handleSubmit = vi.fn();
      renderWithProviders(
        <FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />,
      );
      fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });
      await within(await screen.findByLabelText("発生箇所 1 ロール")).findByRole("option", {
        name: "一般利用者",
      });
      fireEvent.change(screen.getByLabelText("発生箇所 1 ロール"), { target: { value: "5" } });

      fireEvent.click(screen.getByRole("button", { name: "保存" }));

      expect(await screen.findByText("エンドポイントを選択してください")).toBeInTheDocument();
      expect(handleSubmit).not.toHaveBeenCalled();
    });

    it("未登録のエンドポイントをその場で登録して行に選び、Finding は送信しない", async () => {
      vi.mocked(endpointApi.createEndpointApi).mockImplementation(async () => {
        // 登録の後に取り直す選択肢には、登録した行が含まれる
        vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
          option(1, "GET", "/search"),
          option(3, "PUT", "/api/users/{id}"),
        ]);
        return {
          id: 3,
          method: "PUT",
          origin: "",
          path: "/api/users/{id}",
          label: "PUT https://example.com/api/users/{id}",
        } as Awaited<ReturnType<typeof endpointApi.createEndpointApi>>;
      });
      const handleSubmit = vi.fn().mockResolvedValue(undefined);
      renderWithProviders(
        <FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />,
      );
      fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "IDOR" } });

      fireEvent.click(endpointButton(1));
      fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
        target: { value: "put https://example.com/api/users/{id}" },
      });
      fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));

      const dialog = await screen.findByRole("dialog", { name: "エンドポイントの追加" });
      expect(within(dialog).getByLabelText(/メソッド/)).toHaveTextContent("PUT");
      expect(within(dialog).getByLabelText(/パス/)).toHaveValue("/api/users/{id}");
      fireEvent.click(within(dialog).getByRole("button", { name: "エンドポイントを追加" }));

      await waitFor(() =>
        expect(endpointButton(1)).toHaveTextContent("PUT https://example.com/api/users/{id}"),
      );
      expect(endpointApi.createEndpointApi).toHaveBeenCalledWith(1, {
        method: "PUT",
        origin: "https://example.com",
        path: "/api/users/{id}",
      });
      expect(screen.queryByRole("dialog", { name: "エンドポイントの追加" })).toBeNull();
      expect(handleSubmit).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
      expect(handleSubmit.mock.calls[0]?.[0].locations).toEqual([
        { endpointId: 3, parameter: "", roleId: null, target: "OWN" },
      ]);
    });

    it("登録済みのエンドポイントと重なるとダイアログに理由を出し、閉じない", async () => {
      vi.mocked(endpointApi.createEndpointApi).mockRejectedValue(
        new ApiError(409, {}, "同じキーのエンドポイントが存在します"),
      );
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      fireEvent.click(endpointButton(1));
      fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
        target: { value: "/dup" },
      });
      fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));
      const dialog = await screen.findByRole("dialog", { name: "エンドポイントの追加" });
      fireEvent.click(within(dialog).getByRole("button", { name: "エンドポイントを追加" }));

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "同じキーのエンドポイントが存在します",
      );
      expect(screen.getByRole("dialog", { name: "エンドポイントの追加" })).toBeInTheDocument();
    });

    it("StrictMode でも、その場登録のダイアログは開いたまま", async () => {
      renderWithProviders(
        <StrictMode>
          <FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />
        </StrictMode>,
      );
      fireEvent.click(endpointButton(1));
      fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
        target: { value: "/strict" },
      });
      fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));
      const dialog = await screen.findByRole("dialog", { name: "エンドポイントの追加" });

      // close イベントはタスクとして遅れて届く
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(dialog).toBeInTheDocument();
      expect(dialog).toHaveAttribute("open");
    });

    it("メソッドは自由入力で、先頭の英字の語をメソッドとして扱う", async () => {
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      fireEvent.click(endpointButton(1));
      fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
        target: { value: "propfind /dav" },
      });
      fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));
      const dialog = await screen.findByRole("dialog", { name: "エンドポイントの追加" });
      expect(within(dialog).getByRole("button", { name: /メソッド/ })).toHaveTextContent(
        "PROPFIND",
      );
      expect(within(dialog).getByLabelText(/パス/)).toHaveValue("/dav");
    });

    it("選択肢に無いエンドポイントの行があると送信せず、その欄へ移る", async () => {
      // 登録した直後に、別の人がそのエンドポイントを削除した
      vi.mocked(endpointApi.createEndpointApi).mockResolvedValue({
        id: 3,
        method: "PUT",
        origin: "",
        path: "/gone",
      } as Awaited<ReturnType<typeof endpointApi.createEndpointApi>>);
      const handleSubmit = vi.fn();
      renderWithProviders(
        <FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />,
      );
      fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "IDOR" } });
      fireEvent.click(endpointButton(1));
      fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
        target: { value: "PUT /gone" },
      });
      fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));
      const dialog = await screen.findByRole("dialog", { name: "エンドポイントの追加" });
      fireEvent.click(within(dialog).getByRole("button", { name: "エンドポイントを追加" }));
      expect(
        await screen.findByText("削除されたエンドポイントです。選び直してください"),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "保存" }));

      await waitFor(() => expect(endpointButton(1)).toHaveFocus());
      expect(handleSubmit).not.toHaveBeenCalled();
    });

    it("ブラウザがダイアログを閉じても、次の新規作成で開き直せる", async () => {
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      const openCreate = async (query: string) => {
        fireEvent.click(endpointButton(1));
        fireEvent.change(await screen.findByRole("combobox", { name: "検索" }), {
          target: { value: query },
        });
        fireEvent.click(screen.getByRole("option", { name: /を新規作成/ }));
        return screen.findByRole("dialog", { name: "エンドポイントの追加" });
      };
      const first = await openCreate("/a");
      act(() => (first as HTMLDialogElement).close());
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "エンドポイントの追加" })).toBeNull(),
      );

      const second = await openCreate("/b");
      expect(within(second).getByLabelText(/パス/)).toHaveValue("/b");
    });

    it("ロールの無い行（追加前の下書き）も送れ、選択肢に無いロールは送る前に知らせる", async () => {
      const handleSubmit = vi.fn().mockResolvedValue(undefined);
      const { unmount } = renderWithProviders(
        <FindingForm
          cancelTo="/findings"
          domainId={1}
          defaults={{ title: "XSS", locations: [{ endpointId: "1", parameter: "q" }] }}
          onSubmit={handleSubmit}
        />,
      );
      await within(await screen.findByLabelText("発生箇所 1 ロール")).findByRole("option", {
        name: "一般利用者",
      });
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
      expect(handleSubmit.mock.calls[0]?.[0].locations).toEqual([
        { endpointId: 1, parameter: "q", roleId: null, target: "OWN" },
      ]);
      unmount();

      // 下書きを保存した後にロールが削除されたなど
      renderWithProviders(
        <FindingForm
          cancelTo="/findings"
          domainId={1}
          defaults={{ title: "XSS", locations: [{ endpointId: "1", roleId: "9", parameter: "" }] }}
          onSubmit={handleSubmit}
        />,
      );
      expect(
        await screen.findByText("削除されたロールです。選び直してください"),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(screen.getByLabelText("発生箇所 1 ロール")).toHaveFocus());
      expect(handleSubmit).toHaveBeenCalledTimes(1);

      // 欄には選択肢に無い値が選ばれた状態で表示し、「指定しない」を選び直せる
      expect(screen.getByLabelText("発生箇所 1 ロール")).toHaveDisplayValue("削除されたロール");
      fireEvent.change(screen.getByLabelText("発生箇所 1 ロール"), { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(2));
      expect(handleSubmit.mock.calls[1]?.[0].locations).toEqual([
        { endpointId: 1, parameter: "", roleId: null, target: "OWN" },
      ]);
    });

    it("他の利用者のデータは分割したエンドポイントの行だけで選べ、分割していない行で選んでいると送る前に知らせる", async () => {
      vi.mocked(endpointApi.fetchEndpointOptionsApi).mockResolvedValue([
        option(1, "GET", "/search"),
        { ...option(2, "POST", "/login"), split: true },
      ]);
      const handleSubmit = vi.fn().mockResolvedValue(undefined);
      renderWithProviders(
        <FindingForm
          cancelTo="/findings"
          domainId={1}
          defaults={{
            title: "IDOR",
            locations: [
              { endpointId: "1", roleId: "5:OTHER", parameter: "" },
              { endpointId: "2", roleId: "5:OTHER", parameter: "" },
            ],
          }}
          onSubmit={handleSubmit}
        />,
      );
      const other = { name: "一般利用者（他の利用者のデータ）" };
      expect(
        await within(await screen.findByLabelText("発生箇所 2 ロール")).findByRole("option", other),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(screen.getByLabelText("発生箇所 1 ロール")).toHaveFocus());
      expect(handleSubmit).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText("発生箇所 1 ロール"), { target: { value: "5" } });
      expect(
        within(screen.getByLabelText("発生箇所 1 ロール")).queryByRole("option", other),
      ).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
      expect(handleSubmit.mock.calls[0]?.[0].locations).toEqual([
        { endpointId: 1, parameter: "", roleId: 5, target: "OWN" },
        { endpointId: 2, parameter: "", roleId: 5, target: "OTHER" },
      ]);
    });

    it("保存済みの他の利用者のデータは、エンドポイントやロールの削除で分割を解除した後もそのまま送れる", async () => {
      const handleSubmit = vi.fn().mockResolvedValue(undefined);
      renderWithProviders(
        <FindingForm
          cancelTo="/findings"
          domainId={1}
          initialData={{
            ...savedFinding,
            locations: [
              { ...savedFinding.locations[0], role: { id: 6, name: "旧ロール", target: "OTHER" } },
            ],
          }}
          onSubmit={handleSubmit}
        />,
      );
      await within(await screen.findByLabelText("発生箇所 1 ロール")).findByRole("option", {
        name: "一般利用者",
      });
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
      expect(handleSubmit.mock.calls[0]?.[0].locations).toEqual([
        { endpointId: 7, parameter: "id", roleId: 6, target: "OTHER" },
      ]);
    });

    it("ロールを取得できなければ知らせて、再試行できる", async () => {
      vi.mocked(authzApi.fetchRolesApi).mockRejectedValueOnce(new Error("network"));
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("ロールを取得できません");
      fireEvent.click(within(alert).getByRole("button", { name: "再試行" }));
      await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
      expect(screen.getByLabelText("発生箇所 1 ロール")).toBeInTheDocument();
    });

    it("同じエンドポイント・パラメータ・ロールの行が重なると送信しない", async () => {
      const handleSubmit = vi.fn();
      renderWithProviders(
        <FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />,
      );
      fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });
      await chooseEndpoint(1, "GET https://example.com/search");
      fireEvent.click(screen.getByRole("button", { name: "発生箇所を追加" }));
      await chooseEndpoint(2, "GET https://example.com/search");

      fireEvent.click(screen.getByRole("button", { name: "保存" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "同じエンドポイント・パラメータ・ロールの発生箇所が重複しています",
      );
      expect(handleSubmit).not.toHaveBeenCalled();
    });
  });

  it("参考文献の欄は表示中の見出しと同じ名前で読み上げる", () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "参考文献を追加" }));

    expect(screen.getByRole("region", { name: "参考文献" })).toBeInTheDocument();
    expect(screen.getByLabelText("参考文献 1 タイトル")).toBeInTheDocument();
  });

  it("参考文献の発行元は URL から補わない", () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "参考文献を追加" }));

    const url = screen.getByLabelText("参考文献 1 URL");
    fireEvent.change(url, { target: { value: "https://cwe.mitre.org/data/definitions/79.html" } });
    fireEvent.blur(url);
    expect(screen.getByLabelText("参考文献 1 発行元")).toHaveValue("");
  });

  it("参考文献は並べ替え・削除でき、空の行を除いて構造化して送る", async () => {
    const handleSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: "参考文献を追加" }));
    }
    fireEvent.change(screen.getByLabelText("参考文献 1 タイトル"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("参考文献 2 タイトル"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("参考文献 2 URL"), {
      target: { value: "https://example.com/b" },
    });
    fireEvent.click(screen.getByRole("button", { name: "参考文献 2 を上へ移動" }));
    fireEvent.click(screen.getByRole("button", { name: "参考文献 2 を削除" }));
    expect(screen.queryByLabelText("参考文献 3 タイトル")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
    expect(handleSubmit.mock.calls[0]?.[0].references).toEqual([
      { title: "B", url: "https://example.com/b" },
    ]);
  });

  it("URL だけの参考文献はタイトルを求め、送信しない", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });
    fireEvent.click(screen.getByRole("button", { name: "参考文献を追加" }));
    fireEvent.change(screen.getByLabelText("参考文献 1 URL"), {
      target: { value: "https://example.com/" },
    });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("参考文献のタイトルを入力してください")).toBeInTheDocument();
    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("renders conflict warning banner and calls onResolveConflict", () => {
    const handleSubmit = vi.fn();
    const handleResolve = vi.fn();

    renderWithProviders(
      <FindingForm
        cancelTo="/findings"
        domainId={1}
        onSubmit={handleSubmit}
        conflictError="他のユーザーによって更新されました。"
        onResolveConflict={handleResolve}
      />,
    );

    expect(screen.getByText("更新の競合が検知されました")).toBeInTheDocument();
    expect(screen.getByText("他のユーザーによって更新されました。")).toBeInTheDocument();

    const resolveBtn = screen.getByRole("button", { name: "最新データを読み込む" });
    fireEvent.click(resolveBtn);

    expect(handleResolve).toHaveBeenCalled();
  });

  it("submits form data successfully with filtered dynamic fields", async () => {
    const handleSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "XSS脆弱性" },
    });
    fireEvent.click(riskCell("中", "高"));

    const submitBtn = screen.getByRole("button", { name: "保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledTimes(1);
    });

    expect(handleSubmit.mock.lastCall?.[0]).toEqual(
      expect.objectContaining({
        title: "XSS脆弱性",
        severity: "中",
        feasibility: "高",
        notFound: false,
      }),
    );
  });

  it("does not submit when required title is empty", async () => {
    const handleSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);

    const submitBtn = screen.getByRole("button", { name: "保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("タイトルを入力してください")).toBeInTheDocument();
    });
    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("タイトルの誤りを欄を離れた時点で示す", async () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    const title = screen.getByLabelText("タイトル");
    fireEvent.focus(title);
    expect(screen.queryByText("タイトルを入力してください")).not.toBeInTheDocument();
    fireEvent.blur(title);
    expect(await screen.findByText("タイトルを入力してください")).toBeInTheDocument();
  });

  it("テンプレートを挿入している間は保存させない", async () => {
    vi.mocked(templateApi.fetchTemplateOptionsApi).mockResolvedValue([
      {
        id: 1,
        label: "SQL Injection Template",
        category: "",
        attributeIds: [],
        riskLevel: "緊急",
        notFound: false,
      },
    ]);
    vi.mocked(templateApi.fetchTemplateApi).mockReturnValue(new Promise(() => {}));
    const handleSubmit = vi.fn();
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);

    await chooseTemplate(/SQL Injection Template/);
    const save = screen.getByRole("button", { name: "保存" });
    await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(save);
    expect(await screen.findByText("テンプレートを挿入しています")).toBeInTheDocument();
    expect(handleSubmit).not.toHaveBeenCalled();
    // 挿入が終わると入力が置き換わるので、挿入中はほかの欄も入力不可にする
    expect(screen.getByLabelText("タイトル")).toBeDisabled();
  });

  it("applies template data when template is selected", async () => {
    vi.mocked(templateApi.fetchTemplateOptionsApi).mockResolvedValue([
      {
        id: 1,
        label: "SQL Injection Template",
        category: "",
        attributeIds: [],
        riskLevel: "緊急",
        notFound: false,
      },
    ]);

    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      id: 1,
      title: "SQL Injection Template",
      notFound: false,
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "DB改ざんの恐れ",
      feasibilityReason: "ツールで実行可能",
      description: "SQLiテンプレート説明",
      reproductionSteps: ["1. パラメータに ' を挿入"],
      solutions: "プレースホルダ対策",
      otherRemarks: "備考",
      references: [{ title: "SQLi 対策", url: "https://example.com", publisher: "例" }],
      category: "",
      attributeIds: [],
      deleted: false,
      deletedAt: null,
    });

    const handleSubmit = vi.fn();
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);
    const locationRow = screen.getByRole("button", { name: /^発生箇所 1 エンドポイント/ });

    await chooseTemplate(/SQL Injection Template/);

    await waitFor(() => {
      expect(screen.getByDisplayValue("SQL Injection Template")).toBeInTheDocument();
      // テンプレートで変えない発生箇所の行は作り直さない（作り直すと行が一度消えてから現れる動きが出る）
      expect(screen.getByRole("button", { name: /^発生箇所 1 エンドポイント/ })).toBe(locationRow);
      expect(screen.getByRole("textbox", { name: "説明" })).toHaveTextContent(
        "SQLiテンプレート説明",
      );
      expect(screen.getByRole("textbox", { name: "対策方法" })).toHaveTextContent(
        "プレースホルダ対策",
      );
      expect(screen.getByRole("textbox", { name: "再現手順 1" })).toHaveTextContent(
        "1. パラメータに ' を挿入",
      );
      expect(riskLevel()).toHaveTextContent("緊急");
      expect(screen.getByLabelText("参考文献 1 タイトル")).toHaveValue("SQLi 対策");
      expect(screen.getByLabelText("参考文献 1 発行元")).toHaveValue("例");
    });
  });

  it("参考文献が上限を超えると一覧の下にエラーを出し、送信しない", async () => {
    vi.mocked(templateApi.fetchTemplateOptionsApi).mockResolvedValue([
      {
        id: 1,
        label: "参考文献の多いテンプレート",
        category: "",
        attributeIds: [],
        riskLevel: "緊急",
        notFound: false,
      },
    ]);
    vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
      id: 1,
      title: "参考文献の多いテンプレート",
      notFound: false,
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "",
      feasibilityReason: "",
      description: "",
      reproductionSteps: [],
      solutions: "",
      otherRemarks: "",
      references: Array.from({ length: REFERENCES_MAX + 1 }, (_, i) => ({
        title: `文献 ${i + 1}`,
        url: "",
      })),
      category: "",
      attributeIds: [],
      deleted: false,
      deletedAt: null,
    });
    const handleSubmit = vi.fn();
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);
    await chooseTemplate(/参考文献の多いテンプレート/);
    await screen.findByDisplayValue(`文献 ${REFERENCES_MAX + 1}`);

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    // 移せる欄が無いエラーなので、読み上げで伝える
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `参考文献は${REFERENCES_MAX}件以内で入力してください`,
    );
    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("プレビューは保存前の入力を報告書の形で示し、入力に合わせて変わる", async () => {
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    const title = screen.getByLabelText("タイトル");
    fireEvent.change(title, { target: { value: "XSS" } });
    fireEvent.click(riskCell("高", "高"));

    fireEvent.click(screen.getByRole("button", { name: "プレビュー" }));
    const panel = screen.getByRole("complementary", { name: "プレビュー" });
    expect(await within(panel).findByRole("heading", { name: "1. XSS" })).toBeInTheDocument();
    expect(within(panel).getByText("緊急", { selector: ".report-assessment-value" })).toBeVisible();

    fireEvent.click(screen.getByLabelText("発見されなかった脆弱性として扱う"));
    expect(
      await within(panel).findByRole("heading", { name: "1. [未検出] XSS" }),
    ).toBeInTheDocument();
  });

  it("プレビューは、報告書の構成が遷移フローを含めるときだけ紐づけた遷移フローを示す", async () => {
    const finding = {
      id: 9,
      domainId: 1,
      title: "手順飛ばし",
      version: 1,
      notFound: false,
      severity: "その他",
      feasibility: "不可",
      severityReason: "",
      feasibilityReason: "",
      description: "",
      reproductionSteps: [],
      solutions: "",
      otherRemarks: "",
      references: [],
      testItems: [],
      flows: [{ id: 3, name: "購入", deleted: true }],
      assignedUserId: null,
      reviewerUserId: null,
      status: "NOT_STARTED",
      riskLevel: "その他",
      createdAt: "",
      updatedAt: "",
      deleted: false,
      deletedAt: null,
      locations: [],
    } as findingApi.Finding;
    const { unmount } = renderWithProviders(
      <FindingForm domainId={1} cancelTo="/findings" initialData={finding} onSubmit={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "プレビュー" }));
    let panel = screen.getByRole("complementary", { name: "プレビュー" });
    expect(await within(panel).findByRole("heading", { name: /手順飛ばし/ })).toBeInTheDocument();
    await waitFor(() => expect(reportsApi.fetchReportConfigApi).toHaveBeenCalled());
    expect(within(panel).queryByRole("heading", { name: "遷移フロー" })).not.toBeInTheDocument();
    unmount();

    vi.mocked(reportsApi.fetchReportConfigApi).mockResolvedValue({
      layout: "standard",
      author: null,
      defaultAuthor: "",
      sections: reportSections(true),
      version: 1,
    });
    renderWithProviders(
      <FindingForm domainId={1} cancelTo="/findings" initialData={finding} onSubmit={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "プレビュー" }));
    panel = screen.getByRole("complementary", { name: "プレビュー" });
    expect(await within(panel).findByRole("heading", { name: "遷移フロー" })).toBeInTheDocument();
    expect(within(panel).getByText("購入")).toBeInTheDocument();
  });

  describe("テンプレートの挿入の確認", () => {
    const templateA = {
      id: 1,
      title: "Template A",
      notFound: false,
      severity: "高",
      feasibility: "高",
      riskLevel: "緊急",
      severityReason: "",
      feasibilityReason: "",
      description: "テンプレートの説明",
      reproductionSteps: [],
      solutions: "",
      otherRemarks: "",
      references: [],
      category: "",
      attributeIds: [],
      deleted: false,
      deletedAt: null,
    } satisfies templateApi.Template;

    beforeEach(() => {
      vi.mocked(templateApi.fetchTemplateOptionsApi).mockResolvedValue([
        {
          id: 1,
          label: "Template A",
          category: "",
          attributeIds: [],
          riskLevel: "緊急",
          notFound: false,
        },
      ]);
      vi.mocked(templateApi.fetchTemplateApi).mockResolvedValue({
        ...templateA,
        reproductionSteps: [],
        references: [],
      });
    });

    it("テンプレートを取得してから、入力済みで値の異なる項目を挙げて確かめ、キャンセルすると入力を残す", async () => {
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      fireEvent.change(screen.getByLabelText("タイトル"), {
        target: { value: "既存の指摘タイトル" },
      });
      fireEvent.click(riskCell("中", "中"));

      await chooseTemplate(/Template A/);

      const dialog = await screen.findByRole("dialog", {
        name: "テンプレートの内容に置き換えますか？",
      });
      expect(templateApi.fetchTemplateApi).toHaveBeenCalledWith(1);
      const items = within(dialog)
        .getAllByRole("listitem")
        .map((item) => item.textContent);
      expect(items).toEqual(["タイトル", "被害度", "実現度"]);
      await answerConfirm("テンプレートの内容に置き換えますか？", "cancel");
      expect(screen.getByDisplayValue("既存の指摘タイトル")).toBeInTheDocument();
    });

    it("置き換わる項目が無ければ確かめずに挿入する", async () => {
      renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
      // テンプレートと同じ値は置き換えにならない
      fireEvent.click(riskCell("高", "高"));

      await chooseTemplate(/Template A/);

      expect(await screen.findByDisplayValue("Template A")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("Markdown 欄をエディタで編集して送信する", async () => {
    const handleSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={handleSubmit} />);
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });

    const HTTP_STEP = "```http\nGET /?q=<script> HTTP/1.1\n```";
    const fields = {
      被害度の理由: "**理由**",
      説明: "## 概要",
      "再現手順 1": HTTP_STEP,
      対策方法: "エスケープ",
      補足: "なし",
    };
    for (const [name, text] of Object.entries(fields)) {
      const textbox = await screen.findByRole("textbox", { name });
      const view = EditorView.findFromDOM(textbox.closest(".cm-editor") as HTMLElement);
      act(() => view?.dispatch({ changes: { from: 0, insert: text } }));
    }

    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
    expect(handleSubmit.mock.lastCall?.[0]).toEqual(
      expect.objectContaining({
        severityReason: "**理由**",
        description: "## 概要",
        reproductionSteps: [HTTP_STEP],
        solutions: "エスケープ",
        otherRemarks: "なし",
      }),
    );
  });

  it("画像のアップロード中は保存できない", async () => {
    let finish: (v: { key: string; url: string }) => void = () => {};
    vi.mocked(uploadAttachmentApi).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWithProviders(<FindingForm domainId={1} cancelTo="/findings" onSubmit={vi.fn()} />);
    const textbox = await screen.findByRole("textbox", { name: "説明" });
    fireEvent.drop(textbox, {
      dataTransfer: { files: [new File([new Uint8Array(1)], "a.png", { type: "image/png" })] },
    });

    const saveButton = screen.getByRole("button", { name: "保存" });
    await waitFor(() => expect(saveButton).toHaveAttribute("aria-disabled", "true"));
    fireEvent.focus(saveButton);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "画像のアップロードが終わると保存できます",
    );

    act(() => finish({ key: "a.png", url: "/api/attachments/a.png" }));
    await waitFor(() => expect(textbox).toHaveTextContent("![](/api/attachments/a.png)"));
    await waitFor(() => expect(saveButton).not.toHaveAttribute("aria-disabled"));
  });
});

describe("templateReplacedFields", () => {
  const blank = {
    title: "",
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
  } satisfies Parameters<typeof templateReplacedFields>[0];

  it("空の欄と既定の評価は挙げず、入力済みで値の異なる欄はテンプレートで空になる欄も挙げる", () => {
    expect(templateReplacedFields({ ...blank }, { ...blank, title: "T", severity: "高" })).toEqual(
      [],
    );
    expect(
      templateReplacedFields(
        {
          ...blank,
          notFound: true,
          description: "入力済み",
          solutions: "同じ",
          reproductionSteps: [{ value: "手順" }, { value: "" }],
          references: [{ title: "文献", url: "", publisher: "" }],
        },
        {
          ...blank,
          solutions: "同じ",
          reproductionSteps: [{ value: "手順" }],
          references: [{ title: "別の文献", url: "", publisher: "" }],
        },
      ),
    ).toEqual(["未検出", "説明", "参考文献"]);
  });
});
