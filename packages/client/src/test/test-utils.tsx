import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  type RenderOptions,
  type RenderResult,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NuqsAdapter } from "nuqs/adapters/react-router/v7";
import type React from "react";
import { BrowserRouter } from "react-router";
import { expect } from "vitest";
import { AuthProvider } from "../features/auth/auth-context";
import { createQueryClient } from "../shared/api/query-client";
import { UiProvider } from "../shared/components/ui-provider";

/** アプリと同じ通知の設定を持ち、失敗したクエリは再試行しない */
export function createTestQueryClient(): QueryClient {
  const queryClient = createQueryClient();
  // setDefaultOptions は置き換えなので、アプリの既定を引き継いでから retry だけ変える
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  return queryClient;
}

/** ルーターやクエリを使わない部品を、共通部品の Provider だけ付けて描画する */
export function renderWithUi(
  ui: React.ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
): RenderResult {
  return render(ui, { wrapper: UiProvider, ...options });
}

/**
 * 名前が name の「…」メニューを開く。
 * jsdom は、前のテストでフォーカスしていた要素が DOM から外れた後の最初のフォーカス移動で window に blur を送る。
 * Radix のメニューは window の blur で閉じるので、開く前にボタンへフォーカスを移しておく
 */
export async function openMenu(name: string | RegExp): Promise<void> {
  const trigger = await screen.findByRole("button", { name });
  act(() => trigger.focus());
  fireEvent.keyDown(trigger, { key: "Enter" });
}

/**
 * useConfirm の確認ダイアログに答える。title は問いの文言（部分一致なら正規表現）。
 * typeToConfirm 付きのダイアログは typed を入力してから確定する
 */
export async function answerConfirm(
  title: string | RegExp,
  answer: "confirm" | "cancel",
  typed?: string,
): Promise<void> {
  const dialog = await screen.findByRole("dialog", { name: title });
  if (typed !== undefined) {
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: typed } });
  }
  const buttons = within(dialog).getAllByRole("button");
  const cancel = within(dialog).getByRole("button", { name: "キャンセル" });
  // 確定ボタンは常に最後に並ぶ
  fireEvent.click(answer === "cancel" ? cancel : (buttons.at(-1) as HTMLElement));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

/** ComboboxField の一覧を開き、text で検索して先頭の候補（一致が無ければ新規作成）を選ぶ */
export async function chooseInCombobox(trigger: HTMLElement, text: string): Promise<void> {
  fireEvent.click(trigger);
  const search = await screen.findByRole("combobox", { name: "検索" });
  fireEvent.change(search, { target: { value: text } });
  fireEvent.keyDown(search, { key: "Enter" });
}

interface WrapperProps {
  children: React.ReactNode;
}

export function renderWithProviders(
  ui: React.ReactElement,
  options?: {
    route?: string;
    queryClient?: QueryClient;
  } & Omit<RenderOptions, "wrapper">,
): RenderResult & { queryClient: QueryClient } {
  const queryClient = options?.queryClient ?? createTestQueryClient();
  // nuqs の react-router アダプタは window.location を読むので、jsdom の履歴を使う（MemoryRouter の位置は読まれない）
  window.history.replaceState(null, "", options?.route ?? "/");

  const Wrapper: React.FC<WrapperProps> = ({ children }) => {
    return (
      <QueryClientProvider client={queryClient}>
        {/* main.tsx と同じく、移動を transition にしない */}
        <BrowserRouter useTransitions={false}>
          {/* nuqs は画面の状態を先に変え、URL は後から書き換える。続けて書き換えたときの遅れを既定（50ms）より延ばし、
              URL の確認を waitFor で待たないテストが CI の遅い環境だけでなく手元でも落ちやすくする */}
          <NuqsAdapter defaultOptions={{ limitUrlUpdates: { method: "throttle", timeMs: 300 } }}>
            <AuthProvider>
              <UiProvider>{children}</UiProvider>
            </AuthProvider>
          </NuqsAdapter>
        </BrowserRouter>
      </QueryClientProvider>
    );
  };

  return {
    ...render(ui, { wrapper: Wrapper, ...options }),
    queryClient,
  };
}

/** useLeaveConfirm などが、再読み込みやタブを閉じる操作の前に確認を求めているか */
export function beforeUnloadPrevented(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** 一覧 API の応答（1ページに全件が収まる形） */
export function listResponse<T>(items: T[]) {
  return { items, total: items.length, page: 1, pageSize: 50 };
}
