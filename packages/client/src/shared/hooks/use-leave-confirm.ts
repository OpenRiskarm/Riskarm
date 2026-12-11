import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useConfirm } from "../components/confirm-dialog";
import { withoutBasePath } from "../utils/base-path";

let confirmsLeaving = true;

/** この後のページの移動では確認を出さない。移動の前に入力が不要になったとき（デモのデータの初期化）に呼ぶ */
export function leaveWithoutConfirm(): void {
  confirmsLeaving = false;
}

/** 保存していない入力を破棄するかの問い。SidePanel の閉じる操作の確認と共通 */
export const DISCARD_INPUT_TITLE = "保存していない入力を破棄してもよろしいですか？";

/**
 * 保存していない入力があるあいだ、画面を離れる前に確認する。
 * - 再読み込み・タブを閉じる・外部へ移動: ブラウザの beforeunload の確認
 * - アプリ内のリンク: クリックを止めて確認ダイアログを出し、確定したら移動する
 *
 * BrowserRouter には遷移を止める仕組み（useBlocker）が無いので、リンクのクリックを捕まえる。
 * 次は止められない: ブラウザの戻る・進む、navigate() などのプログラムによる遷移。
 * 次は捕まえない: 新しいタブで開く操作、download 属性のリンク、http(s) 以外（blob: など）、
 * パスとクエリが同じでハッシュだけ違うリンク（画面を離れない）。
 *
 * title は失うものがフォームの入力でないとき（作成直後だけ表示するトークンの値、インポートのプレビューで編集した内容）だけ渡す。
 * body は、破棄すると何が起きるかが題名から読み取れないときだけ渡す
 */
export function useLeaveConfirm(
  active: boolean,
  title: string = DISCARD_INPUT_TITLE,
  body?: string,
): void {
  const confirm = useConfirm();
  const navigate = useNavigate();

  useEffect(() => {
    if (!active) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (confirmsLeaving) event.preventDefault();
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      // 新しいタブで開く操作は今の画面を離れない
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      // 押せないリンク（保存の通信中のキャンセルなど）は、リンクの側でクリックを止める
      if (anchor.getAttribute("aria-disabled") === "true") return;
      const url = new URL(anchor.href, window.location.href);
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }
      const to = `${withoutBasePath(url.pathname)}${url.search}${url.hash}`;
      event.preventDefault();
      event.stopPropagation();
      void confirm({ title, body, confirmLabel: "破棄して移動", danger: true }).then(
        (confirmed) => {
          if (confirmed) navigate(to);
        },
      );
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    // react-router の Link より先に受け取るため、キャプチャフェーズで登録する
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active, title, body, confirm, navigate]);
}
