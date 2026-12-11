/**
 * デモの build か。サーバーを Service Worker の中で動かし、デモの帯と案内を表示する。
 * build のときに定数になるので、通常の build ではデモのコードが除かれる
 */
export const IS_DEMO = import.meta.env.MODE === "demo";
