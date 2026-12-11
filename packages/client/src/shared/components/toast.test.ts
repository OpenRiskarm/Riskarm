import { toast as sonnerToast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "./toast";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

describe("toast", () => {
  beforeEach(() => vi.clearAllMocks());

  it("エラーは表示時間を指定しなければ 8 秒にし、ほかの指定は渡す", () => {
    toast.error("保存できませんでした", { description: "通信エラー" });

    expect(sonnerToast.error).toHaveBeenCalledWith("保存できませんでした", {
      description: "通信エラー",
      duration: 8000,
    });
  });

  it("エラーでも呼び出し側の表示時間を優先する", () => {
    toast.error("保存できませんでした", { duration: Number.POSITIVE_INFINITY });

    expect(sonnerToast.error).toHaveBeenCalledWith("保存できませんでした", {
      duration: Number.POSITIVE_INFINITY,
    });
  });

  it("エラー以外の通知は表示時間を変えない", () => {
    toast.success("保存しました");
    toast("通知");

    expect(sonnerToast.success).toHaveBeenCalledWith("保存しました");
    expect(sonnerToast).toHaveBeenCalledWith("通知", undefined);
  });
});
