// @vitest-environment jsdom
import { DEFAULT_REPORT_HEADER } from "@riskarm/shared";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { uploadAttachmentApi } from "../../shared/api/attachments";
import { toast } from "../../shared/components/toast";
import { buildSetting } from "../../test/fixtures";
import { answerConfirm, beforeUnloadPrevented, renderWithProviders } from "../../test/test-utils";
import * as authApi from "../auth/api";
import { REPORT_HEADER_ASPECT } from "../reports/components/report-header-band";
import * as settingsApi from "./api";
import { SettingsPage } from "./pages/settings-page";

vi.mock("../../shared/components/toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../shared/api/attachments", () => ({ uploadAttachmentApi: vi.fn() }));

vi.mock("../auth/api", () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  checkAuthApi: vi.fn(),
}));

vi.mock("./api", () => ({
  fetchSettingsApi: vi.fn(),
  updateSettingsApi: vi.fn(),
  fetchChannelTypesApi: vi.fn(),
  fetchChannelsApi: vi.fn(),
  createChannelApi: vi.fn(),
  updateChannelApi: vi.fn(),
  deleteChannelApi: vi.fn(),
}));

const mockSetting = buildSetting();

const discordType: settingsApi.ChannelTypeInfo = {
  type: "discord",
  label: "Discord",
  fields: [
    {
      name: "webhookUrl",
      label: "Webhook URL",
      type: "url",
      placeholder: "https://discord.com/api/webhooks/...",
    },
  ],
};

/** 種別の取得が終わって選択肢が出てから、追加するチャネルの種別を選ぶ */
const chooseChannelType = async (type: string) => {
  const select = await screen.findByLabelText<HTMLSelectElement>("追加するチャネルの種別");
  await waitFor(() => expect(select.querySelector(`option[value="${type}"]`)).not.toBeNull());
  fireEvent.change(select, { target: { value: type } });
};

describe("SettingsPage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(settingsApi.fetchChannelTypesApi).mockResolvedValue([discordType]);
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([]);
  });

  it("renders page title and loads existing settings", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "システム設定" })).toBeInTheDocument();
      expect(screen.getByDisplayValue("脆弱性診断結果_{{domain.name}}")).toBeInTheDocument();
      expect(screen.getByDisplayValue("[未検出]")).toBeInTheDocument();
    });
  });

  it("validates required reportTitle and notFoundPrefix", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("脆弱性診断結果_{{domain.name}}")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("報告書のタイトル"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("未検出の脆弱性のタイトルの先頭につける文字"), {
      target: { value: "" },
    });

    const submitBtn = screen.getByRole("button", { name: "設定を保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("報告書のタイトルを入力してください")).toBeInTheDocument();
      expect(
        screen.getByText("未検出の脆弱性のタイトルの先頭につける文字を入力してください"),
      ).toBeInTheDocument();
    });
    expect(settingsApi.updateSettingsApi).not.toHaveBeenCalled();
  });

  it("displays error banner when fetchSettingsApi fails", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockRejectedValue(new Error("ネットワークエラー"));

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "設定の取得に失敗しました: ネットワークエラー",
      );
    });
    // 既定値のフォームを保存して設定を上書きしないよう、フォームを出さない
    expect(screen.queryByRole("button", { name: "設定を保存" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("報告書のタイトル")).not.toBeInTheDocument();
  });

  it("未保存の変更があるときだけ、画面を離れる前に確認する", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);

    renderWithProviders(<SettingsPage />);
    const title = await screen.findByDisplayValue("脆弱性診断結果_{{domain.name}}");
    expect(beforeUnloadPrevented()).toBe(false);

    fireEvent.change(title, { target: { value: "別のタイトル" } });
    await screen.findByText("未保存の変更があります");
    expect(beforeUnloadPrevented()).toBe(true);
  });

  it("ロゴの縦横比が分かる前に数値欄で変えた位置は、読み込んだときに帯の中へ収める", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({
        reportHeaderLogo: "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg",
        reportHeaderLogoX: 3,
        reportHeaderLogoY: 20,
        reportHeaderLogoHeight: 60,
      }),
    );

    const { container } = renderWithProviders(<SettingsPage />);
    const left = await screen.findByLabelText("左（%）");
    // 縦横比が分からない間は、帯の幅いっぱいまで入る
    fireEvent.change(left, { target: { value: "95" } });
    fireEvent.blur(left);
    expect(left).toHaveValue(95);

    const probe = container.querySelector("img[hidden]") as HTMLImageElement;
    // 高さ 60% で幅が帯の 20% になる縦横比
    Object.defineProperties(probe, {
      naturalWidth: { value: (20 / 60) * REPORT_HEADER_ASPECT * 100 },
      naturalHeight: { value: 100 },
    });
    fireEvent.load(probe);

    await waitFor(() => expect(left).toHaveValue(80));
  });

  it("ロゴの角を反対の角より先へドラッグしても、裏返らず下限の高さで止まり、帯からはみ出さない", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({
        reportHeaderLogo: "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg",
        reportHeaderLogoX: 1,
        reportHeaderLogoY: 30,
        reportHeaderLogoHeight: 20,
      }),
    );
    // ReactCrop は帯の大きさを getBoundingClientRect で読む
    const band = { width: 900, height: 900 / REPORT_HEADER_ASPECT };
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      ...band,
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: band.width,
      bottom: band.height,
      toJSON: () => ({}),
    });
    onTestFinished(() => rect.mockRestore());

    const { container } = renderWithProviders(<SettingsPage />);
    await screen.findByRole("button", { name: "ロゴを削除" });
    const probe = container.querySelector("img[hidden]") as HTMLImageElement;
    Object.defineProperties(probe, { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } });
    fireEvent.load(probe);
    const corner = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(".ReactCrop__drag-handle.ord-se");
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });

    // 右下の角をロゴの左上の角より左上へ動かす
    const start = { x: band.width * 0.2, y: band.height * 0.5 };
    fireEvent.pointerDown(corner, { clientX: start.x, clientY: start.y, isPrimary: true });
    fireEvent.pointerMove(document, { clientX: 1, clientY: 1, isPrimary: true });
    fireEvent.pointerUp(document, { clientX: 1, clientY: 1, isPrimary: true });

    expect(screen.getByLabelText("左（%）")).toHaveValue(1);
    expect(screen.getByLabelText("上（%）")).toHaveValue(30);
    expect(screen.getByLabelText("高さ（%）")).toHaveValue(Math.round((8 / 95) * 1000) / 10);
  });

  it("ロゴの数値欄はドラッグと同じ値を表示・変更し、帯からはみ出さない範囲に収める", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({
        reportHeaderLogo: "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg",
        reportHeaderLogoX: 3,
        reportHeaderLogoY: 20,
        reportHeaderLogoHeight: 60,
      }),
    );
    vi.mocked(settingsApi.updateSettingsApi).mockImplementation(async (params) =>
      buildSetting(params),
    );

    const { container } = renderWithProviders(<SettingsPage />);
    await screen.findByRole("button", { name: "ロゴを削除" });
    const probe = container.querySelector("img[hidden]") as HTMLImageElement;
    // 帯（1131:95）の高さ 60% で、幅が帯の 20% になる縦横比
    const logoAspect = (20 / 60) * REPORT_HEADER_ASPECT;
    Object.defineProperties(probe, {
      naturalWidth: { value: logoAspect * 100 },
      naturalHeight: { value: 100 },
    });
    fireEvent.load(probe);
    const selection = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(".ReactCrop__crop-selection");
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });

    const left = screen.getByLabelText("左（%）");
    const top = screen.getByLabelText("上（%）");
    const height = screen.getByLabelText("高さ（%）");
    expect(left).toHaveValue(3);
    expect(top).toHaveValue(20);
    expect(height).toHaveValue(60);

    // 数値欄の値はドラッグの選択範囲と同じフォームの値に書き込む
    fireEvent.change(left, { target: { value: "50" } });
    expect(selection.style.left).toBe("50%");
    // 0.1% より細かい値は丸めて書き込み、丸めた値を示す
    fireEvent.change(left, { target: { value: "12.34" } });
    expect(left).toHaveValue(12.3);
    expect(selection.style.left).toBe("12.3%");
    fireEvent.change(left, { target: { value: "50" } });
    // 打ち直すために空にした欄は、値を変えず空のまま残す
    fireEvent.change(left, { target: { value: "" } });
    expect(left).toHaveValue(null);
    expect(selection.style.left).toBe("50%");

    // 幅 20% のロゴは左 80% より右へ置けない
    fireEvent.change(left, { target: { value: "95" } });
    expect(left).toHaveValue(80);
    // 高さ 60% のロゴは上 40% より下へ置けない
    fireEvent.change(top, { target: { value: "70" } });
    expect(top).toHaveValue(40);
    // 左上を動かさずに広げられるのは、帯の下端まで（上 40% なら 60%）
    fireEvent.change(height, { target: { value: "90" } });
    expect(height).toHaveValue(60);
    // 右端まで（左 80% なら幅 20%、高さ 60%）
    fireEvent.change(top, { target: { value: "10" } });
    fireEvent.change(height, { target: { value: "90" } });
    expect(height).toHaveValue(60);
    fireEvent.change(left, { target: { value: "3" } });
    fireEvent.change(height, { target: { value: "90" } });
    expect(height).toHaveValue(90);

    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() => expect(settingsApi.updateSettingsApi).toHaveBeenCalled());
    const saved = vi.mocked(settingsApi.updateSettingsApi).mock.lastCall?.[0];
    const width = ((saved?.reportHeaderLogoHeight ?? 0) * logoAspect) / REPORT_HEADER_ASPECT;
    expect((saved?.reportHeaderLogoX ?? 0) + width).toBeLessThanOrEqual(100 + 1e-9);
    expect(
      (saved?.reportHeaderLogoY ?? 0) + (saved?.reportHeaderLogoHeight ?? 0),
    ).toBeLessThanOrEqual(100);
  });

  it("保存すると保存の行に保存した時刻を示し、編集すると未保存と示す", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 0, 1, 10, 30));
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.updateSettingsApi).mockResolvedValue(
      buildSetting({
        reportTitle: "更新タイトル_{{domain.name}}",
        notFoundPrefix: "[問題なし]",
        sessionTtlDays: 30,
      }),
    );

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("脆弱性診断結果_{{domain.name}}")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("報告書のタイトル"), {
      target: { value: "更新タイトル_{{domain.name}}" },
    });
    fireEvent.change(screen.getByLabelText("未検出の脆弱性のタイトルの先頭につける文字"), {
      target: { value: "[問題なし]" },
    });
    fireEvent.change(screen.getByLabelText("ログインの有効期間（日）"), {
      target: { value: "30" },
    });
    expect(await screen.findByText("未保存の変更があります")).toHaveAttribute("role", "status");
    const submitBtn = screen.getByRole("button", { name: "設定を保存" });
    fireEvent.click(submitBtn);

    expect(await screen.findByText("保存しました 10:30")).toHaveAttribute("role", "status");
    expect(settingsApi.updateSettingsApi).toHaveBeenCalledWith({
      reportTitle: "更新タイトル_{{domain.name}}",
      notFoundPrefix: "[問題なし]",
      reportAuthor: "",
      sessionTtlDays: 30,
      ...DEFAULT_REPORT_HEADER,
      // 帯の色は検証で #rrggbb の小文字にする
      reportHeaderColorStart: "#0d0f1c",
      reportHeaderColorEnd: "#293056",
    });
    expect(toast.success).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("報告書のタイトル"), {
      target: { value: "別のタイトル" },
    });
    expect(await screen.findByText("未保存の変更があります")).toBeInTheDocument();
  });

  it("アップロードしたロゴと帯の色を保存し、ロゴの削除では null を送る", async () => {
    const logo = "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.updateSettingsApi).mockImplementation(async (params) =>
      buildSetting(params),
    );
    vi.mocked(uploadAttachmentApi).mockResolvedValue({ key: "logo.svg", url: logo });

    renderWithProviders(<SettingsPage />);
    const deleteLogo = await screen.findByRole("button", { name: "ロゴを削除" });
    expect(deleteLogo).toHaveAttribute("aria-disabled", "true");

    fireEvent.change(screen.getByLabelText("ロゴの画像"), {
      target: { files: [new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })] },
    });
    await waitFor(() => expect(deleteLogo).not.toHaveAttribute("aria-disabled"));
    fireEvent.change(screen.getByLabelText("帯の色（右端）"), { target: { value: "#112233" } });
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));

    await waitFor(() =>
      expect(settingsApi.updateSettingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ reportHeaderLogo: logo, reportHeaderColorEnd: "#112233" }),
      ),
    );

    fireEvent.click(deleteLogo);
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() =>
      expect(settingsApi.updateSettingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ reportHeaderLogo: null }),
      ),
    );
  });

  it("帯の色は 16 進の値でも入力でき、16 進の色として解釈できない値は欄に誤りを示して送らない", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.updateSettingsApi).mockImplementation(async (params) =>
      buildSetting(params),
    );

    renderWithProviders(<SettingsPage />);
    const hex = await screen.findByLabelText("帯の色（左端）");
    const swatch = screen.getByLabelText("帯の色（左端）の色見本");

    fireEvent.change(hex, { target: { value: "red" } });
    // 16 進の色として解釈できない値の間は、色見本と帯に保存済みの色を示す
    expect(swatch).toHaveValue(mockSetting.reportHeaderColorStart.toLowerCase());
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    expect(
      await screen.findByText("帯の色は #rrggbb または #rgb の 16 進で指定してください"),
    ).toBeInTheDocument();
    expect(hex).toHaveAttribute("aria-invalid", "true");
    expect(settingsApi.updateSettingsApi).not.toHaveBeenCalled();

    // 短い形と # の無い値も受け付け、色見本にも同じ色を示す
    fireEvent.change(hex, { target: { value: "ABC" } });
    expect(swatch).toHaveValue("#aabbcc");
    fireEvent.blur(hex);
    expect(hex).toHaveValue("#aabbcc");
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() =>
      expect(settingsApi.updateSettingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ reportHeaderColorStart: "#aabbcc" }),
      ),
    );

    // 色見本で選んだ色は 16 進の欄にも出す
    fireEvent.change(swatch, { target: { value: "#102030" } });
    expect(hex).toHaveValue("#102030");
  });

  it("16 進の欄が色として解釈できない間に色見本を開くと、欄を色見本の色にし、同じ色を選んでも保存できる", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.updateSettingsApi).mockImplementation(async (params) =>
      buildSetting(params),
    );

    renderWithProviders(<SettingsPage />);
    const hex = await screen.findByLabelText("帯の色（左端）");
    const swatch = screen.getByLabelText("帯の色（左端）の色見本");
    const savedColor = mockSetting.reportHeaderColorStart.toLowerCase();

    fireEvent.change(hex, { target: { value: "red" } });
    // 色見本は保存済みの色を示しているので、同じ色を選んでも変更のイベントは起きない
    fireEvent.click(swatch);
    expect(hex).toHaveValue(savedColor);
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await waitFor(() =>
      expect(settingsApi.updateSettingsApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ reportHeaderColorStart: savedColor }),
      ),
    );
  });

  it("保存済みのロゴを読み込んでも配置を直さず、読み込めなければ画面に示す", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    // 帯の右端からわずかにはみ出す位置（ReactCrop の丸めで保存されうる値）
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({
        reportHeaderLogo: "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg",
        reportHeaderLogoX: 90,
      }),
    );

    const { container } = renderWithProviders(<SettingsPage />);
    await screen.findByRole("button", { name: "ロゴを削除" });
    const probe = container.querySelector("img[hidden]") as HTMLImageElement;
    Object.defineProperties(probe, {
      naturalWidth: { value: 400 },
      naturalHeight: { value: 100 },
    });
    fireEvent.load(probe);
    await waitFor(() => expect(container.querySelector(".ReactCrop")).not.toBeNull());
    expect(screen.queryByText("未保存の変更があります")).not.toBeInTheDocument();

    fireEvent.error(probe);
    expect(await screen.findByText("ロゴの画像を読み込めませんでした")).toBeInTheDocument();
  });

  it("ロゴの数値欄はロゴが無い・読み込めない間は値を変えられず、理由をツールチップで示す", async () => {
    const logo = "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(uploadAttachmentApi).mockResolvedValue({ key: "logo.svg", url: logo });

    const { container } = renderWithProviders(<SettingsPage />);
    const height = await screen.findByLabelText("高さ（%）");
    const expectBlocked = async (reason: string) => {
      expect(height).toHaveAttribute("aria-disabled", "true");
      expect(height).toHaveAttribute("readonly");
      fireEvent.focus(height);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
      fireEvent.blur(height);
      await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    };
    await expectBlocked("ロゴがありません");

    fireEvent.change(screen.getByLabelText("ロゴの画像"), {
      target: { files: [new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })] },
    });
    // 読み込みの間も入力できる（読み込んだときに帯へ収める）
    await waitFor(() => expect(height).not.toHaveAttribute("aria-disabled"));
    expect(height).not.toHaveAttribute("readonly");

    fireEvent.error(container.querySelector("img[hidden]") as HTMLImageElement);
    await waitFor(() => expect(height).toHaveAttribute("aria-disabled", "true"));
    await expectBlocked("ロゴの画像を読み込めませんでした");
  });

  it("ロゴの署名だけが変わる再取得では、編集中の値を消さない", async () => {
    const logo = "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({ reportHeaderLogo: `${logo}?exp=1&sig=${"A".repeat(43)}` }),
    );

    const { queryClient } = renderWithProviders(<SettingsPage />);
    const title = await screen.findByDisplayValue("脆弱性診断結果_{{domain.name}}");
    fireEvent.change(title, { target: { value: "編集中のタイトル" } });

    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(
      buildSetting({ reportHeaderLogo: `${logo}?exp=2&sig=${"B".repeat(43)}` }),
    );
    // 再取得の結果を画面に反映し終えてから確かめる
    await act(() => queryClient.refetchQueries());
    expect(settingsApi.fetchSettingsApi).toHaveBeenCalledTimes(2);

    expect(screen.getByLabelText("報告書のタイトル")).toHaveValue("編集中のタイトル");
  });

  it("ロゴを保存した後に色を変えて戻すと、未保存の変更は無い", async () => {
    const logo = "/api/attachments/0192f3a4-5b6c-4d7e-8f90-123456789abc.svg";
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    // 応答のロゴは、アップロードの応答と別の署名が付く
    let exp = 1;
    vi.mocked(settingsApi.updateSettingsApi).mockImplementation(async (params) =>
      buildSetting({ ...params, reportHeaderLogo: `${logo}?exp=${++exp}` }),
    );
    vi.mocked(settingsApi.fetchSettingsApi).mockImplementation(async () =>
      buildSetting({ reportHeaderLogo: `${logo}?exp=${++exp}` }),
    );
    vi.mocked(uploadAttachmentApi).mockResolvedValue({ key: "logo.svg", url: `${logo}?exp=1` });

    renderWithProviders(<SettingsPage />);
    const deleteLogo = await screen.findByRole("button", { name: "ロゴを削除" });
    fireEvent.change(screen.getByLabelText("ロゴの画像"), {
      target: { files: [new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })] },
    });
    await waitFor(() => expect(deleteLogo).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(screen.getByRole("button", { name: "設定を保存" }));
    await screen.findByText(/保存しました/);
    await waitFor(() => expect(settingsApi.fetchSettingsApi).toHaveBeenCalledTimes(2));

    const color = screen.getByLabelText("帯の色（右端）");
    const saved = (color as HTMLInputElement).value;
    fireEvent.change(color, { target: { value: "#112233" } });
    await screen.findByText("未保存の変更があります");
    fireEvent.change(color, { target: { value: saved } });

    await waitFor(() =>
      expect(screen.queryByText("未保存の変更があります")).not.toBeInTheDocument(),
    );
  });

  it("handles update failure and shows error toast", async () => {
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.updateSettingsApi).mockRejectedValue(new Error("サーバーエラー"));

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("脆弱性診断結果_{{domain.name}}")).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole("button", { name: "設定を保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("設定の保存に失敗しました", {
        description: "サーバーエラー",
      });
    });
  });
});

describe("通知チャネル設定", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("riskarm_token", "admin-token");
    vi.mocked(authApi.checkAuthApi).mockResolvedValue({
      user: { id: 1, username: "admin", isAdmin: true },
    });
    vi.mocked(settingsApi.fetchSettingsApi).mockResolvedValue(mockSetting);
    vi.mocked(settingsApi.fetchChannelTypesApi).mockResolvedValue([discordType]);
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([]);
  });

  it("入力欄はサーバーが返す定義から描画される（画面側に種別ごとのコードを持たない）", async () => {
    vi.mocked(settingsApi.fetchChannelTypesApi).mockResolvedValue([
      {
        type: "slack",
        label: "Slack",
        fields: [{ name: "token", label: "Botトークン", type: "text" }],
      },
    ]);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("通知チャネル")).toBeInTheDocument();
    });

    // 種別ごとのコードが画面側に無くても、サーバーが返した種別を選べる
    await chooseChannelType("slack");

    await waitFor(() => {
      expect(screen.getByLabelText("Botトークン")).toBeInTheDocument();
    });
  });

  it("チャネルを追加できる", async () => {
    vi.mocked(settingsApi.createChannelApi).mockResolvedValue({
      id: 1,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
      enabled: true,
      createdAt: "2026-01-01",
    });

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("通知チャネルはまだありません。")).toBeInTheDocument();
    });

    await chooseChannelType("discord");
    fireEvent.change(await screen.findByLabelText("Webhook URL"), {
      target: { value: "https://discord.com/api/webhooks/1/x" },
    });
    fireEvent.click(screen.getByRole("button", { name: /追加/ }));

    await waitFor(() => {
      expect(settingsApi.createChannelApi).toHaveBeenCalledWith({
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
      });
      expect(toast.success).toHaveBeenCalledWith("通知チャネルを追加しました");
    });
  });

  it("サーバー側（アダプタ）の検証エラーを表示する", async () => {
    vi.mocked(settingsApi.createChannelApi).mockRejectedValue(
      new Error("Discord Webhook URL（https://discord.com/api/webhooks/...）を入力してください"),
    );

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText("追加するチャネルの種別")).toBeInTheDocument();
    });

    await chooseChannelType("discord");
    fireEvent.change(await screen.findByLabelText("Webhook URL"), {
      target: { value: "https://example.com/hook" },
    });
    fireEvent.click(screen.getByRole("button", { name: /追加/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("通知チャネルの追加に失敗しました", {
        description:
          "Discord Webhook URL（https://discord.com/api/webhooks/...）を入力してください",
      });
    });
  });

  it("追加に成功したらフォームを空に戻す（二重登録を誘発しない）", async () => {
    vi.mocked(settingsApi.createChannelApi).mockResolvedValue({
      id: 1,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
      enabled: true,
      createdAt: "2026-01-01",
    });

    renderWithProviders(<SettingsPage />);

    await chooseChannelType("discord");
    fireEvent.change(await screen.findByLabelText("Webhook URL"), {
      target: { value: "https://discord.com/api/webhooks/1/x" },
    });
    fireEvent.click(screen.getByRole("button", { name: /追加/ }));

    await waitFor(() => {
      expect(screen.queryByLabelText("Webhook URL")).not.toBeInTheDocument();
    });
    expect((screen.getByLabelText("追加するチャネルの種別") as HTMLSelectElement).value).toBe("");
  });

  it("既存チャネルの設定を保存できる", async () => {
    const channel = {
      id: 3,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/old" },
      enabled: true,
      createdAt: "2026-01-01",
    };
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([channel]);
    vi.mocked(settingsApi.updateChannelApi).mockResolvedValue(channel);

    renderWithProviders(<SettingsPage />);

    fireEvent.change(await screen.findByLabelText("Webhook URL"), {
      target: { value: "https://discord.com/api/webhooks/1/new" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変更を保存" }));

    await waitFor(() => {
      expect(settingsApi.updateChannelApi).toHaveBeenCalledWith(3, {
        config: { webhookUrl: "https://discord.com/api/webhooks/1/new" },
        enabled: undefined,
      });
      expect(toast.success).toHaveBeenCalledWith("通知チャネルを更新しました");
    });
  });

  it("サーバー側で値が変わったら入力欄も追従する（古い値で上書きしない）", async () => {
    const channel = {
      id: 3,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/old" },
      enabled: true,
      createdAt: "2026-01-01",
    };
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([channel]);
    vi.mocked(settingsApi.updateChannelApi).mockResolvedValue({ ...channel, enabled: false });

    renderWithProviders(<SettingsPage />);
    await screen.findByLabelText("Webhook URL");

    // 別タブで webhook が差し替えられた状態を再現してから再取得を起こす
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      { ...channel, config: { webhookUrl: "https://discord.com/api/webhooks/1/other-tab" } },
    ]);
    fireEvent.click(screen.getByLabelText("Discord #3 チャネルを有効にする"));

    await waitFor(() => {
      expect(screen.getByLabelText("Webhook URL")).toHaveValue(
        "https://discord.com/api/webhooks/1/other-tab",
      );
    });
  });

  it("既存チャネルを無効化・削除できる", async () => {
    const channel = {
      id: 3,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
      enabled: true,
      createdAt: "2026-01-01",
    };
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([channel]);
    vi.mocked(settingsApi.updateChannelApi).mockResolvedValue({ ...channel, enabled: false });
    vi.mocked(settingsApi.deleteChannelApi).mockResolvedValue(undefined);

    renderWithProviders(<SettingsPage />);

    fireEvent.click(await screen.findByLabelText("Discord #3 チャネルを有効にする"));

    await waitFor(() => {
      expect(settingsApi.updateChannelApi).toHaveBeenCalledWith(3, {
        config: undefined,
        enabled: false,
      });
    });
    // 切り替えの結果は Switch の横に示し、トーストは出さない
    expect(await screen.findByText("保存しました")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Discord #3 チャネルを有効にする" }),
    ).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Discord #3 チャネルを削除" }));
    // 設定は復元できないので、行の名前を入力して確定する
    await answerConfirm(/Discord #3/, "confirm", "Discord #3");

    await waitFor(() => {
      expect(settingsApi.deleteChannelApi).toHaveBeenCalledWith(3);
      expect(toast.success).toHaveBeenCalledWith("通知チャネルを削除しました");
    });
  });

  it("削除は確認をキャンセルすると実行されない", async () => {
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      {
        id: 3,
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
        enabled: true,
        createdAt: "2026-01-01",
      },
    ]);
    renderWithProviders(<SettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Discord #3 チャネルを削除" }));

    // 確認文は削除対象の行を特定できること（同種チャネルが複数ありうる）
    await answerConfirm(/Discord #3/, "cancel");
    expect(settingsApi.deleteChannelApi).not.toHaveBeenCalled();
  });

  it("更新・削除の失敗はトーストで通知する", async () => {
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      {
        id: 3,
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
        enabled: true,
        createdAt: "2026-01-01",
      },
    ]);
    vi.mocked(settingsApi.updateChannelApi).mockRejectedValue(new Error("更新失敗"));
    vi.mocked(settingsApi.deleteChannelApi).mockRejectedValue(new Error("削除失敗"));

    renderWithProviders(<SettingsPage />);

    fireEvent.click(await screen.findByLabelText("Discord #3 チャネルを有効にする"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("通知チャネルの更新に失敗しました", {
        description: "更新失敗",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Discord #3 チャネルを削除" }));
    await answerConfirm(/Discord #3/, "confirm", "Discord #3");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("通知チャネルの削除に失敗しました", {
        description: "削除失敗",
      }),
    );
  });

  it("種別一覧の取得失敗を握りつぶさない", async () => {
    vi.mocked(settingsApi.fetchChannelTypesApi).mockRejectedValue(new Error("種別取得エラー"));

    renderWithProviders(<SettingsPage />);

    const alerts = await screen.findAllByRole("alert");
    expect(
      alerts.some((alert) =>
        alert.textContent?.includes("利用可能なチャネル種別の取得に失敗しました: 種別取得エラー"),
      ),
    ).toBe(true);
  });

  it("サーバーに存在しない種別のチャネルは編集不可と明示する", async () => {
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      { id: 4, type: "slack", config: { token: "x" }, enabled: true, createdAt: "2026-01-01" },
    ]);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /サーバーが対応していない.*削除してください/,
      );
    });
    // 削除だけはできる必要がある
    expect(screen.getByRole("button", { name: "slack #4 チャネルを削除" })).toBeInTheDocument();
  });

  it("種別一覧が取得できないだけの場合は「サーバーが対応していない」と言わない", async () => {
    // 誤って「削除してください」と案内すると、正常な設定を消させてしまう
    vi.mocked(settingsApi.fetchChannelTypesApi).mockRejectedValue(new Error("種別取得エラー"));
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      {
        id: 3,
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
        enabled: true,
        createdAt: "2026-01-01",
      },
    ]);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/チャネル種別を取得できないため編集できません/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/削除してください/)).not.toBeInTheDocument();
  });

  it("同一種別を複数登録しても操作対象を区別できる", async () => {
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([
      {
        id: 3,
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/staging" },
        enabled: true,
        createdAt: "2026-01-01",
      },
      {
        id: 7,
        type: "discord",
        config: { webhookUrl: "https://discord.com/api/webhooks/1/prod" },
        enabled: true,
        createdAt: "2026-01-01",
      },
    ]);

    renderWithProviders(<SettingsPage />);

    // 曖昧一致で例外にならないこと自体が検証対象
    expect(await screen.findByRole("button", { name: "Discord #3 チャネルを削除" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Discord #7 チャネルを削除" })).toBeVisible();
    expect(screen.getByLabelText("Webhook URL（Discord #3）")).toHaveValue(
      "https://discord.com/api/webhooks/1/staging",
    );
    expect(screen.getByLabelText("Webhook URL（Discord #7）")).toHaveValue(
      "https://discord.com/api/webhooks/1/prod",
    );
  });

  it("内容が同じ再取得では入力中の値を消さない", async () => {
    const channel = {
      id: 3,
      type: "discord",
      config: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
      enabled: true,
      createdAt: "2026-01-01",
    };
    vi.mocked(settingsApi.fetchChannelsApi).mockResolvedValue([channel]);
    vi.mocked(settingsApi.updateChannelApi).mockResolvedValue({ ...channel, enabled: false });

    renderWithProviders(<SettingsPage />);

    const input = await screen.findByLabelText("Webhook URL（Discord #3）");
    fireEvent.change(input, { target: { value: "https://discord.com/api/webhooks/1/typing" } });

    // バックグラウンドの再取得（内容は同一）で入力中の値が巻き戻らないこと
    fireEvent.click(screen.getByLabelText("Discord #3 チャネルを有効にする"));
    await waitFor(() => expect(settingsApi.updateChannelApi).toHaveBeenCalled());

    expect(screen.getByLabelText("Webhook URL（Discord #3）")).toHaveValue(
      "https://discord.com/api/webhooks/1/typing",
    );
  });

  it("チャネル取得に失敗したときは「通知チャネルはまだありません。」を出さない", async () => {
    vi.mocked(settingsApi.fetchChannelsApi).mockRejectedValue(new Error("取得エラー"));

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/通知チャネルの取得に失敗しました/)).toBeInTheDocument();
    });
    expect(screen.queryByText("通知チャネルはまだありません。")).not.toBeInTheDocument();
  });
});
