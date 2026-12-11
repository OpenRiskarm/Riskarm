// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConfirm, renderWithProviders } from "../../test/test-utils";
import { BulkDeleteBar } from "./bulk-delete-bar";
import { toast } from "./toast";

const TITLE = "スキャン記録「nmap」「nikto」を削除してもよろしいですか？";

function renderBar(props: Partial<React.ComponentProps<typeof BulkDeleteBar>> = {}) {
  const onApplied = vi.fn();
  const remove = vi.fn().mockResolvedValue({ deletedIds: [1, 2] });
  renderWithProviders(
    <BulkDeleteBar
      noun="スキャン記録"
      selected={[
        { id: 1, name: "nmap" },
        { id: 2, name: "nikto" },
      ]}
      total={5}
      loading={false}
      pending={false}
      remove={remove}
      onClear={vi.fn()}
      onApplied={onApplied}
      {...props}
    />,
  );
  const clickDelete = () => fireEvent.click(screen.getByRole("button", { name: "削除" }));
  return { onApplied, remove, clickDelete };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("BulkDeleteBar", () => {
  it("確認を取り消すと送らない", async () => {
    const { remove, onApplied, clickDelete } = renderBar();
    clickDelete();
    await answerConfirm(TITLE, "cancel");
    expect(remove).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("元に戻せない削除は、確認で元に戻せないことを示し、結果に元に戻す操作を添えない", async () => {
    const success = vi.spyOn(toast, "success");
    const { remove, onApplied, clickDelete } = renderBar({
      body: "添付したファイルも削除されます。",
    });
    clickDelete();
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(dialog).toHaveAccessibleDescription("添付したファイルも削除されます。 元に戻せません。");
    await answerConfirm(TITLE, "confirm");
    await waitFor(() => expect(remove).toHaveBeenCalledWith([1, 2]));
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(success).toHaveBeenCalledWith(
      "2件のスキャン記録を削除しました",
      expect.objectContaining({ action: undefined }),
    );
  });

  it("元に戻せる削除は、削除した行だけを元に戻す", async () => {
    const success = vi.spyOn(toast, "success");
    const restore = vi.fn();
    const { clickDelete } = renderBar({
      restore,
      remove: vi.fn().mockResolvedValue({ deletedIds: [2] }),
    });
    clickDelete();
    await answerConfirm(TITLE, "confirm");
    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, options] = success.mock.lastCall ?? [];
    expect(message).toBe("2件中1件のスキャン記録を削除しました。残りはすでに削除されていました");
    renderWithProviders((options as { action: React.ReactElement }).action);
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(restore).toHaveBeenCalledWith([2]);
  });

  it("4件以上を選ぶと、題名に件数を書き、本文に名前を並べる", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `記録${i + 1}`);
    const { clickDelete } = renderBar({
      selected: names.map((name, i) => ({ id: i + 1, name })),
    });
    clickDelete();
    const dialog = await screen.findByRole("dialog", {
      name: "選択した12件のスキャン記録を削除してもよろしいですか？",
    });
    const listed = within(dialog)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(listed).toEqual([...names.slice(0, 10), "ほか2件"]);
  });

  it("削除に失敗したら onApplied を呼ばない（選択を残す）", async () => {
    const { onApplied, clickDelete } = renderBar({
      remove: vi.fn().mockRejectedValue(new Error("通信エラー")),
    });
    clickDelete();
    await answerConfirm(TITLE, "confirm");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onApplied).not.toHaveBeenCalled();
  });
});
