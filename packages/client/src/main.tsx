import { QueryClientProvider } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { NuqsAdapter } from "nuqs/adapters/react-router/v7";
import React from "react";
import { createPortal } from "react-dom";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";
import { Toaster } from "sonner";
import { z } from "zod";
import { App } from "./app";
import { AuthProvider } from "./features/auth/auth-context";
import { startDemoServer } from "./features/demo/demo-server";
import { IS_DEMO } from "./features/demo/is-demo";
import { createQueryClient } from "./shared/api/query-client";
import { TOAST_HOTKEY } from "./shared/components/keyboard-shortcuts";
import { getToastHost } from "./shared/components/toast-host";
import { UiProvider } from "./shared/components/ui-provider";
import { discardLegacyFormDrafts } from "./shared/hooks/use-form-draft";
import { useTheme } from "./shared/hooks/use-theme";
import { BASE_PATH } from "./shared/utils/base-path";
import "./index.css";

// フォームの検証エラーは画面に表示するので、zod の既定の文面を日本語にする
z.config(z.locales.ja());

// sonner の既定のアイコンはアプリのアイコン（lucide）と線の太さが違うので差し替える
const TOAST_ICONS = {
  success: <CircleCheck className="size-4 text-success-text" aria-hidden="true" />,
  error: <CircleAlert className="size-4 text-danger-text" aria-hidden="true" />,
  warning: <TriangleAlert className="size-4 text-warning-text" aria-hidden="true" />,
  info: <Info className="size-4 text-info-text" aria-hidden="true" />,
};

// 開いているモーダルの中か body 直下に置く（toast-host.ts）
const ThemedToaster: React.FC = () =>
  createPortal(
    <Toaster
      theme={useTheme()}
      // パネルを開いている間の位置は index.css で、パネルの左へずらす
      position="top-right"
      // 既定の幅（356px）では文末の 1 文字だけが次の行へ送られるので広げる。
      // 浮いている層は角丸を付けず、枠と影で示す
      style={{ "--width": "28rem", "--border-radius": "0" } as React.CSSProperties}
      containerAriaLabel="通知"
      // キーボード操作の一覧と同じ定義を使う
      hotkey={TOAST_HOTKEY}
      icons={TOAST_ICONS}
      // sonner の CSS は layer の外にあるので important を付けて上書きする。
      // 種類は左端の 2px の帯とアイコンの色で示し、面は種類によらず同じにする。
      // sonner はフォーカスの枠を影で出すので、影を変えた代わりにアプリのフォーカスの枠（focusRingClass）を付ける
      toastOptions={{
        classNames: {
          toast:
            "items-start! gap-2! border-border-strong! border-l-2! bg-surface-raised! text-text-primary! shadow-lg! focus-visible:outline-2! focus-visible:outline-offset-2! focus-visible:outline-focus!",
          icon: "mt-0.5!",
          title: "text-pretty",
          description: "text-pretty text-text-secondary!",
          success: "border-l-success!",
          error: "border-l-danger!",
          warning: "border-l-warning!",
          info: "border-l-info!",
        },
      }}
    />,
    getToastHost(),
  );

discardLegacyFormDrafts();

const queryClient = createQueryClient();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to find the root element");
}

// デモでは、API を受ける Service Worker がこのページを制御してから描画する
if (IS_DEMO) {
  try {
    await startDemoServer();
  } catch (error) {
    rootElement.textContent = error instanceof Error ? error.message : String(error);
    throw error;
  }
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* 移動を transition で包むと、次の画面を読み込む間も前の画面が残る。押したらすぐ次の画面のスケルトンを出す */}
      <BrowserRouter basename={BASE_PATH} useTransitions={false}>
        <NuqsAdapter>
          <AuthProvider>
            <UiProvider>
              <App />
            </UiProvider>
            <ThemedToaster />
          </AuthProvider>
        </NuqsAdapter>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
