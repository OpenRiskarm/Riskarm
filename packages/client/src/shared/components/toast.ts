import { type ExternalToast, toast as sonnerToast } from "sonner";

/** エラーは原因と次の操作を読み終えられるよう、ほかの通知（sonner の既定 4 秒）より長く出す */
const ERROR_DURATION_MS = 8000;

const { promise: _promise, ...sonnerMethods } = sonnerToast;

/** sonner の toast から promise を除いた形。Omit だけでは呼び出しの型が消えるので、呼び出しの型を加える */
type AppToast = ((...args: Parameters<typeof sonnerToast>) => ReturnType<typeof sonnerToast>) &
  Omit<typeof sonnerToast, "promise">;

/**
 * アプリの通知。sonner の toast と同じ使い方で、error だけ既定の表示時間を長くする（呼び出し側の duration が優先）。
 * sonner を直接 import せず、これを使う。
 * promise は提供しない。失敗の通知を sonner が error を通さずに出すので、表示時間がそろわない
 *
 * @example
 * toast.success("保存しました");
 * toast.error("保存できませんでした", { description: describeError(error) });
 */
export const toast: AppToast = Object.assign(
  (message: Parameters<typeof sonnerToast>[0], data?: ExternalToast) => sonnerToast(message, data),
  {
    ...sonnerMethods,
    error: (message: Parameters<typeof sonnerToast.error>[0], data?: ExternalToast) =>
      sonnerToast.error(message, { ...data, duration: data?.duration ?? ERROR_DURATION_MS }),
  },
);
