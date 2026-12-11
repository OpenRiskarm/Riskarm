/**
 * 取得した後に他の更新があり、送られた version が一致しないときの 409 の本文。
 * 画面からも API からも使うので、次の操作は「取得し直す」とだけ書く。code で重複などの 409 と区別する
 */
export const VERSION_CONFLICT = {
  error: "取得した後に内容が更新されています。最新の内容を取得し直してください。",
  code: "version",
} as const;
