// @vitest-environment jsdom
import { DOMAIN_LIMITS, PERIOD_ORDER_ERROR } from "@riskarm/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { DomainForm } from "./components/domain-form";

describe("DomainForm", () => {
  it("renders form fields with default values", () => {
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={vi.fn()} />);

    expect(screen.getByLabelText(/ドメイン名/)).toBeInTheDocument();
    expect(screen.getByLabelText("URL")).toBeInTheDocument();
    expect(screen.getByLabelText("開始日")).toBeInTheDocument();
    expect(screen.getByLabelText("終了日")).toBeInTheDocument();
    expect(screen.getByLabelText("説明")).toBeInTheDocument();
    expect(screen.getByText("診断実施項目")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存" })).toBeInTheDocument();
  });

  it("validates required name field before calling onSubmit", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByText("ドメイン名を入力してください")).toBeInTheDocument();
    });
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("submits valid form data including dynamic survey items", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "社内システム" },
    });
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://internal.example.com" },
    });

    fireEvent.click(screen.getByRole("button", { name: "項目を追加" }));

    const inputs = screen.getAllByRole("textbox", { name: /^診断実施項目 / });
    expect(inputs.length).toBe(2);

    fireEvent.change(inputs[0], { target: { value: "SQLインジェクション検査" } });
    fireEvent.change(inputs[1], { target: { value: "XSS検査" } });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "社内システム",
          url: "https://internal.example.com",
          surveyItems: ["SQLインジェクション検査", "XSS検査"],
        }),
        expect.anything(),
      );
    });
  });

  it("名称の欄を離れた時点で検証し、送信前でもエラーを出す", async () => {
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={vi.fn()} />);

    const name = screen.getByLabelText(/ドメイン名/);
    fireEvent.focus(name);
    fireEvent.blur(name);

    expect(await screen.findByText("ドメイン名を入力してください")).toBeInTheDocument();
  });

  it("診断実施項目の欄は表示中の見出しと同じ名前で読み上げる", () => {
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={vi.fn()} />);

    expect(screen.getByRole("group", { name: "診断実施項目" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "診断実施項目 1" })).toBeInTheDocument();
  });

  it("項目を削除したら次の項目の削除ボタンへ、最後の 1 件なら追加ボタンへフォーカスを移す", async () => {
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "項目を追加" }));
    fireEvent.click(screen.getByRole("button", { name: "診断実施項目 1 を削除" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "診断実施項目 1 を削除" })).toHaveFocus(),
    );

    fireEvent.click(screen.getByRole("button", { name: "診断実施項目 1 を削除" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "項目を追加" })).toHaveFocus());
    expect(screen.queryByRole("textbox", { name: /診断実施項目/ })).not.toBeInTheDocument();
  });

  it("validates invalid URL format", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "テスト" },
    });
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "invalid-url" },
    });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByLabelText("URL")).toHaveAttribute("aria-invalid", "true");
    });
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("validates that end date must be after start date", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "テスト" },
    });
    fireEvent.change(screen.getByLabelText("開始日"), {
      target: { value: "2026-09-10" },
    });
    fireEvent.change(screen.getByLabelText("終了日"), {
      target: { value: "2026-09-01" },
    });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    // 2 つの欄にまたがる誤りなので、1 か所に出して両方の欄から参照する
    await screen.findByText(PERIOD_ORDER_ERROR);
    expect(screen.getAllByText(PERIOD_ORDER_ERROR)).toHaveLength(1);
    for (const label of ["開始日", "終了日"]) {
      const field = screen.getByLabelText(label);
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(PERIOD_ORDER_ERROR);
    }
    expect(mockSubmit).not.toHaveBeenCalled();

    // 開始日を直しても誤りが消える
    fireEvent.change(screen.getByLabelText("開始日"), {
      target: { value: "2026-08-31" },
    });
    await waitFor(() => {
      expect(screen.queryByText(PERIOD_ORDER_ERROR)).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText("開始日")).not.toHaveAttribute("aria-invalid");
  });

  it("accepts same-day start and end dates", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);

    fireEvent.change(screen.getByLabelText(/ドメイン名/), {
      target: { value: "単日診断" },
    });
    fireEvent.change(screen.getByLabelText("開始日"), {
      target: { value: "2026-09-10" },
    });
    fireEvent.change(screen.getByLabelText("終了日"), {
      target: { value: "2026-09-10" },
    });

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "単日診断",
        }),
        expect.anything(),
      );
    });
  });

  it("populates initialData correctly for editing", () => {
    const initialData = {
      id: 10,
      name: "既存システム",
      description: "スコープ詳細",
      url: "https://existing.example.com",
      startDate: "2026-10-01T00:00:00.000Z",
      endDate: "2026-10-15T00:00:00.000Z",
      surveyItems: ["SQLi", "CSRF"],
      attributeIds: [],
      createdAt: "2026-09-01T00:00:00.000Z",
      deleted: false,
      deletedAt: null,
    };

    renderWithProviders(
      <DomainForm
        cancelTo="/domains"
        initialData={initialData}
        onSubmit={vi.fn()}
        submitLabel="ドメインを保存"
      />,
    );

    expect(screen.getByDisplayValue("既存システム")).toBeInTheDocument();
    expect(screen.getByDisplayValue("https://existing.example.com")).toBeInTheDocument();
    expect(screen.getByDisplayValue("スコープ詳細")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2026-10-01")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2026-10-15")).toBeInTheDocument();
    expect(screen.getByDisplayValue("SQLi")).toBeInTheDocument();
    expect(screen.getByDisplayValue("CSRF")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ドメインを保存" })).toBeInTheDocument();
  });
});

describe("DomainForm の長さの上限", () => {
  it("説明と診断実施項目の上限を超えると、その欄にエラーを出して送らない", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);
    fireEvent.change(screen.getByLabelText(/ドメイン名/), { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText("説明"), { target: { value: "x".repeat(10_001) } });
    fireEvent.change(screen.getByLabelText("診断実施項目 1"), {
      target: { value: "y".repeat(201) },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("説明は10000文字以内で入力してください")).toBeInTheDocument();
    expect(
      screen.getByText("診断実施項目は1項目200文字以内で入力してください"),
    ).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("URL が上限の長さを超えると、その欄をエラーにして送らない", async () => {
    const mockSubmit = vi.fn();
    renderWithProviders(<DomainForm cancelTo="/domains" onSubmit={mockSubmit} />);
    fireEvent.change(screen.getByLabelText(/ドメイン名/), { target: { value: "a" } });
    const url = "https://example.com/";
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: url.padEnd(DOMAIN_LIMITS.url + 1, "x") },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByLabelText("URL")).toHaveAttribute("aria-invalid", "true");
    });
    expect(mockSubmit).not.toHaveBeenCalled();
  });
});
