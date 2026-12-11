import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageCropDialog, type ImageCropResult } from "./image-crop-dialog";

const file = new File([new Uint8Array(4)], "shot.jpg", { type: "image/jpeg" });

/** jsdom は画像を読み込まないので、load イベントで読み込み完了を再現する */
function renderLoaded(onResolve: (result: ImageCropResult | null) => void) {
  render(<ImageCropDialog file={file} onResolve={onResolve} />);
  fireEvent.load(screen.getByRole("img", { name: "切り抜き対象の画像" }));
}

describe("ImageCropDialog", () => {
  let finishBlob: (blob: Blob | null) => void = () => {};

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      finishBlob = callback;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("画像の読み込みが終わるまでは切り抜けない（1x1 の空画像を作らない）", () => {
    render(<ImageCropDialog file={file} onResolve={vi.fn()} />);
    expect(screen.getByRole("button", { name: "切り抜いて挿入" })).toBeDisabled();
    fireEvent.load(screen.getByRole("img", { name: "切り抜き対象の画像" }));
    expect(screen.getByRole("button", { name: "切り抜いて挿入" })).toBeEnabled();
  });

  it("読み込み後は画像全体を選択しており、すぐ切り抜いて挿入できる", async () => {
    const onResolve = vi.fn();
    renderLoaded(onResolve);
    fireEvent.change(screen.getByLabelText("キャプション"), { target: { value: "ログイン画面" } });
    fireEvent.click(screen.getByRole("button", { name: "切り抜いて挿入" }));
    await act(async () => finishBlob(new Blob(["png"], { type: "image/png" })));

    expect(onResolve).toHaveBeenCalledTimes(1);
    const result = onResolve.mock.calls[0][0] as ImageCropResult;
    expect(result.file.name).toBe("shot.png");
    expect(result.file.type).toBe("image/png");
    expect(result.caption).toBe("ログイン画面");
  });

  it("切り抜き処理中はキャンセルや別の操作を受け付けず、結果を二重に返さない", async () => {
    const onResolve = vi.fn();
    renderLoaded(onResolve);
    fireEvent.click(screen.getByRole("button", { name: "切り抜いて挿入" }));

    expect(screen.getByRole("button", { name: "キャンセル" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "そのまま挿入" })).toBeDisabled();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onResolve).not.toHaveBeenCalled();

    await act(async () => finishBlob(new Blob(["png"], { type: "image/png" })));
    expect(onResolve).toHaveBeenCalledTimes(1);
  });

  it("切り抜けなかったら理由を表示し、元画像での挿入は選べる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onResolve = vi.fn();
    renderLoaded(onResolve);
    fireEvent.click(screen.getByRole("button", { name: "切り抜いて挿入" }));
    await act(async () => finishBlob(null));

    expect(screen.getByRole("alert")).toHaveTextContent("切り抜いた画像を生成できませんでした");
    fireEvent.click(screen.getByRole("button", { name: "そのまま挿入" }));
    expect(onResolve).toHaveBeenCalledWith({ file, caption: "" });
  });

  it("Esc（cancel イベント）ではキャンセル扱いにする", () => {
    const onResolve = vi.fn();
    render(<ImageCropDialog file={file} onResolve={onResolve} />);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onResolve).toHaveBeenCalledWith(null);
  });
});
