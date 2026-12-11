// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { TemplateForm } from "./components/template-form";

const riskCell = (severity: string, feasibility: string) =>
  screen.getByRole("radio", { name: new RegExp(`^被害度 ${severity}・実現度 ${feasibility}（`) });

describe("TemplateForm", () => {
  it("renders form fields with default values", () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={handleSubmit} />);

    expect(screen.getByLabelText("タイトル")).toBeInTheDocument();
    expect(screen.getByLabelText("発見されなかった脆弱性として扱う")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "被害度と実現度" })).toBeInTheDocument();
    expect(riskCell("その他", "不可")).toBeChecked();
  });

  it("handles notFound checkbox to hide risk matrix and set notFound", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={handleSubmit} />);

    const checkbox = screen.getByLabelText("発見されなかった脆弱性として扱う");
    fireEvent.click(checkbox);

    expect(checkbox).toBeChecked();
    // Markdown 欄の表示の切り替えも radio なので、マトリクスの group で確かめる
    expect(screen.queryByRole("group", { name: "被害度と実現度" })).not.toBeInTheDocument();
  });

  it("未検出に切り替えても入力済みの評価値を消さずに送信する", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(
      <TemplateForm
        cancelTo="/templates"
        onSubmit={handleSubmit}
        initialData={{
          id: 1,
          riskLevel: "緊急",
          title: "SQLi",
          notFound: false,
          severity: "重大",
          feasibility: "高",
          severityReason: "DB改ざんの恐れ",
          feasibilityReason: "容易に再現",
          description: "説明",
          reproductionSteps: ["手順1"],
          solutions: "対策",
          otherRemarks: "",
          references: [],
          category: "",
          attributeIds: [],
          deleted: false,
          deletedAt: null,
        }}
      />,
    );

    fireEvent.click(screen.getByLabelText("発見されなかった脆弱性として扱う"));
    fireEvent.click(screen.getByRole("button", { name: /保存|登録|更新/ }));

    await waitFor(() => {
      expect(handleSubmit.mock.lastCall?.[0]).toEqual(
        expect.objectContaining({
          notFound: true,
          severity: "重大",
          feasibility: "高",
          severityReason: "DB改ざんの恐れ",
          feasibilityReason: "容易に再現",
          reproductionSteps: ["手順1"],
        }),
      );
    });
  });

  it("submits valid form data", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={handleSubmit} />);

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "New XSS Template" },
    });
    fireEvent.click(riskCell("中", "中"));

    const submitBtn = screen.getByRole("button", { name: "保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit.mock.lastCall?.[0]).toEqual(
        expect.objectContaining({
          title: "New XSS Template",
          severity: "中",
          feasibility: "中",
          notFound: false,
        }),
      );
    });
  });

  it("validates required title field", async () => {
    const handleSubmit = vi.fn();
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={handleSubmit} />);

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "" },
    });

    const submitBtn = screen.getByRole("button", { name: "保存" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("タイトルを入力してください")).toBeInTheDocument();
    });
    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it("タイトルの欄を離れた時点で検証し、送信前でもエラーを出す", async () => {
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={vi.fn()} />);

    const title = screen.getByLabelText("タイトル");
    fireEvent.focus(title);
    fireEvent.blur(title);

    expect(await screen.findByText("タイトルを入力してください")).toBeInTheDocument();
  });

  it("Markdown 欄をエディタで編集して送信する", async () => {
    const handleSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={handleSubmit} />);
    fireEvent.change(screen.getByLabelText("タイトル"), { target: { value: "XSS" } });

    const fields = {
      実現度の理由: "認証不要",
      説明: "## 概要",
      "再現手順 1": "`<script>` を送信",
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
        feasibilityReason: "認証不要",
        description: "## 概要",
        reproductionSteps: ["`<script>` を送信"],
        solutions: "エスケープ",
        otherRemarks: "なし",
      }),
    );
  });
  // 画面には説明文を置かず、? を押したとき（ホバー・フォーカスでも）だけ出す
  it("Markdown の入力欄の ? から穴埋めの記号の説明を開ける", async () => {
    renderWithProviders(<TemplateForm cancelTo="/templates" onSubmit={vi.fn()} />);

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "説明の穴埋めの記号" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent("!!TODO!!");
  });
});
