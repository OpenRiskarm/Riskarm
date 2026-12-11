import { clearAllFormDrafts } from "../../shared/hooks/use-form-draft";
import { leaveWithoutConfirm } from "../../shared/hooks/use-leave-confirm";

const SERVICE_WORKER_URL = `${import.meta.env.BASE_URL}sw.js`;

/** Service Worker に依頼を送り、完了の返信を待つ */
function request(worker: ServiceWorker, message: "claim" | "reset"): Promise<void> {
  const channel = new MessageChannel();
  return new Promise((resolve, reject) => {
    channel.port1.onmessage = ({ data }: MessageEvent<{ ok: boolean; error?: string }>) =>
      data.ok ? resolve() : reject(new Error(data.error));
    worker.postMessage(message, [channel.port2]);
  });
}

/** デモのサーバー（Service Worker）を登録し、このページの API のリクエストを受けられるようになるまで待つ */
export async function startDemoServer(): Promise<void> {
  const container = navigator.serviceWorker;
  if (!container) {
    throw new Error("このブラウザでは Service Worker を使えないため、デモを表示できません。");
  }
  // 初めて開いたときと強制的に再読み込みしたときは、ページが Service Worker の制御の外にある
  const controlled = new Promise<void>((resolve) =>
    container.addEventListener("controllerchange", () => resolve(), { once: true }),
  );
  await container.register(SERVICE_WORKER_URL, { scope: import.meta.env.BASE_URL });
  const registration = await container.ready;
  if (container.controller) return;
  if (registration.active) await request(registration.active, "claim");
  await controlled;
}

// テーマは初期化の後も保つ（use-theme.ts のキー）
const THEME_STORAGE_KEY = "riskarm:theme";

/**
 * 保存したデータを消して最初の状態に戻し、ログイン画面を開き直す。
 * 同じ origin で配信する他のページのキーは消さない
 */
export async function resetDemo(): Promise<void> {
  const worker = navigator.serviceWorker.controller;
  if (!worker)
    throw new Error("デモのサーバーに接続していません。ページを再読み込みしてください。");
  await request(worker, "reset");
  // 消したデータへの入力は残しても使えないので、画面を離れる確認を出さずに移動する。
  // 下書きはログアウトと同じ方法で消し、表示中のフォームが保存待ちの入力を書き戻さないようにする
  leaveWithoutConfirm();
  clearAllFormDrafts();
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(storage)) {
      if (key.startsWith("riskarm") && key !== THEME_STORAGE_KEY) storage.removeItem(key);
    }
  }
  // 履歴に残すと、戻る操作で初期化の前のデータを表示した画面に戻る
  window.location.replace(`${import.meta.env.BASE_URL}login`);
}
