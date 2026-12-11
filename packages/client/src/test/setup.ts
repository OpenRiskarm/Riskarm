import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";
import { vi } from "vitest";

// jsdom には Element.animate とレイアウト計算がないため、並べ替えのアニメーションは付けない
vi.mock("@formkit/auto-animate", () => ({ default: () => ({}) }));

// 一覧や詳細は表示用の設定を読む。テストごとに用意しなくてよいよう既定値を返す（必要なテストは上書きする）
vi.mock("../shared/api/display-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared/api/display-settings")>()),
  fetchDisplaySettingsApi: vi.fn().mockResolvedValue({ notFoundPrefix: "[未検出]" }),
}));

// 診断観点・テンプレート・ドメインのフォームと一覧は属性の一覧を読む。既定は空にする（必要なテストは上書きする）
vi.mock("../features/attributes/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../features/attributes/api")>()),
  fetchAttributesApi: vi.fn().mockResolvedValue([]),
}));

// CodeMirror を載せたフォームは並列実行時に描画が遅れるため、find*/waitFor の待ち時間を延ばす
configure({ asyncUtilTimeout: 10000 });

// jsdom にはレイアウト計算がないため、CodeMirror が呼ぶ API を空の矩形で補う
const emptyRect = () => new DOMRect(0, 0, 0, 0);
const emptyRectList = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;

if (!Range.prototype.getClientRects) Range.prototype.getClientRects = emptyRectList;
if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = emptyRect;
if (!document.elementFromPoint) document.elementFromPoint = () => null;

// <dialog> と Popover API も jsdom では未実装のことがある
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
}
if (!HTMLDialogElement.prototype.close) {
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
}
if (!HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function (this: HTMLElement) {
    this.dataset.popoverOpen = "true";
  };
  HTMLElement.prototype.hidePopover = function (this: HTMLElement) {
    delete this.dataset.popoverOpen;
  };
  HTMLElement.prototype.togglePopover = function (this: HTMLElement) {
    if (this.dataset.popoverOpen) this.hidePopover();
    else this.showPopover();
    return Boolean(this.dataset.popoverOpen);
  };
}

// Radix（Popover の位置合わせ・DropdownMenu のポインター操作）と cmdk が使う API を補う
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!globalThis.PointerEvent) {
  globalThis.PointerEvent = class extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? "mouse";
    }
  } as unknown as typeof PointerEvent;
}
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// jsdom には checkVisibility が無く、テストでは Tailwind の CSS を読み込まないので、style 属性などで display: none の祖先があれば見えないとする
if (!Element.prototype.checkVisibility) {
  Element.prototype.checkVisibility = function (this: Element) {
    for (let el: Element | null = this; el; el = el.parentElement) {
      if (getComputedStyle(el).display === "none") return false;
    }
    return true;
  };
}
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// Node の URL.createObjectURL は jsdom の File を受け付けないため差し替える
URL.createObjectURL = () => "blob:jsdom";
URL.revokeObjectURL = () => {};

// エディタは React.lazy で遅延読み込みするので、初回 import の遅さでテストが時間切れにならないよう
// 重い依存だけ先に読んでおく（エディタ本体を読むと各テストの vi.mock が効かなくなる）
await Promise.all([
  import("@uiw/react-codemirror"),
  import("@codemirror/lang-markdown"),
  import("@codemirror/language-data"),
  import("react-image-crop"),
]);

// sonner は読み込んだ時点で通知の CSS を head に追加する。jsdom の getComputedStyle は要素ごとに全規則と照合するので、
// 名前付きの getByRole が約 5 倍遅くなり、並列で実行すると時間切れになる。ほかの CSS と同じく読み込まない
// biome-ignore lint/style/noRestrictedImports: 通知の CSS を取り除くために sonner を先に読み込む（toast は使わない）
await import("sonner");
for (const style of document.head.querySelectorAll("style")) {
  if (style.textContent?.includes("[data-sonner-toaster]")) style.remove();
}
