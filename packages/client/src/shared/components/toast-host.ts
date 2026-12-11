/**
 * 通知（sonner の Toaster）を描画する要素。モーダルを開いている間は外側が inert になり、
 * 通知が操作も読み上げもされないので、一番上のモーダルの中へ要素ごと移す。
 * 要素を DOM 上で移すだけなので Toaster は作り直されず、表示中の通知も残る。
 */
let host: HTMLElement | null = null;
const openDialogs: HTMLElement[] = [];

function place(): void {
  if (!host) return;
  const target = openDialogs.at(-1) ?? document.body;
  if (host.parentElement !== target) target.append(host);
}

/** Toaster の portal の先。アプリで1回だけ使う */
export function getToastHost(): HTMLElement {
  if (!host) {
    host = document.createElement("div");
    // サイドパネルを開いている間の位置を index.css で変えるための data 属性。
    // 報告書の印刷では、付録の後ろに別のページの要素として扱われ白紙が増えるので出さない
    host.dataset.toastHost = "";
    host.className = "print:hidden";
    place();
  }
  return host;
}

/**
 * モーダルを開いた直後に呼び、通知をその中へ移す。返す関数は閉じる前（dialog が DOM から外れる前）に呼ぶ。
 * 入れ子のときは一番上のモーダルへ移し、閉じたら1つ下のモーダルか body へ戻す
 */
export function showToastsIn(dialog: HTMLElement): () => void {
  openDialogs.push(dialog);
  place();
  return () => {
    const index = openDialogs.lastIndexOf(dialog);
    if (index !== -1) openDialogs.splice(index, 1);
    place();
  };
}
