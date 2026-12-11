import { D1_MAX_VALUE_BYTES } from "@riskarm/shared";
import { bodyLimit } from "hono/body-limit";

const tooLarge = (detail: string) =>
  `インポートするデータが大きすぎます（${detail}上限${D1_MAX_VALUE_BYTES}バイト）。分割してインポートしてください`;

/** インポートの本文の上限。上限を超える本文は検証（CPU 時間を使う）の前に 413 で断る */
export const importBodyLimit = () =>
  bodyLimit({
    maxSize: D1_MAX_VALUE_BYTES,
    onError: (c) => c.json({ error: tooLarge("") }, 413),
  });

/**
 * JSON 1つでバインドする値が D1 の値の上限を超えるときの理由。収まれば undefined。
 * 本文は上限内でも、既定値や導出した値を加えると超えることがある
 *
 * @param message 理由の文言。省略するとインポートの文言
 * @example
 * d1ValueTooLargeError(payload, (bytes) => `ステップの合計が大きすぎます（${bytes}バイト）`)
 */
export const d1ValueTooLargeError = (
  payload: string,
  message: (bytes: number) => string = (bytes) => tooLarge(`${bytes}バイト、`),
): string | undefined => {
  const bytes = new TextEncoder().encode(payload).length;
  return bytes > D1_MAX_VALUE_BYTES ? message(bytes) : undefined;
};
