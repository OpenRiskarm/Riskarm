/** 想定外の例外の 500 の本文。これ以外の文面の 5xx は、サーバーが返した理由として画面に表示する */
export const INTERNAL_SERVER_ERROR = "サーバーでエラーが発生しました";

/** 管理者用の操作を管理者以外が行ったときの 403 の本文。API トークンは管理者のものでもこれになる */
export const ADMIN_REQUIRED = {
  error: "管理者だけが行える操作です",
  code: "admin_required",
} as const;

/** ブラウザのセッションでだけ行える操作を API トークンで行ったときの 403 の本文 */
export const SESSION_REQUIRED = {
  error: "APIトークンでは行えない操作です",
  code: "session_required",
} as const;

/** 読み取り専用の API トークンで GET / HEAD 以外の操作を行ったときの 403 の本文 */
export const READ_ONLY_TOKEN = {
  error: "読み取り専用のAPIトークンでは行えない操作です",
  code: "read_only_token",
} as const;
