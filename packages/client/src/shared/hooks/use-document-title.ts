import { useEffect } from "react";

const APP_NAME = "Riskarm";

/**
 * タブと履歴に出る文書の題名を、画面の題名に合わせる。PageHeader は title から呼ぶ。
 * PageHeader を使わない画面は、画面の題名を渡して自分で呼ぶ。
 * 画面を離れたらアプリ名に戻し、次の画面の読み込み中に前の画面の題名を残さない
 */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} - ${APP_NAME}` : APP_NAME;
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);
}
