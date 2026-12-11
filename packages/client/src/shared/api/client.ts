import { ADMIN_REQUIRED } from "@riskarm/shared";

const TOKEN_KEY = "riskarm_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function removeToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

/**
 * サーバーが 403 admin_required を返したときに window へ出すイベント。
 * 別の管理者に権限を外された可能性があるので、AuthProvider がログイン中のユーザーを取り直す
 */
export const ADMIN_REQUIRED_EVENT = "riskarm:admin-required";

export class ApiError extends Error {
  constructor(
    public status: number,
    public data: unknown,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** サーバーに届かなかった（オフライン、DNS、CORS など）。原因は cause に残す */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super("サーバーに接続できません", { cause });
    this.name = "NetworkError";
  }
}

export interface ApiFetchOptions extends RequestInit {
  /** ログインの要求。保存済みのトークンを付けず、401 でもトークンを消さず未認証イベントも出さない */
  anonymous?: boolean;
}

function isSameOriginUrl(path: string): boolean {
  if (path.startsWith("/") && !path.startsWith("//")) return true;
  try {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    return new URL(path, origin).origin === origin;
  } catch {
    return false;
  }
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const response = await apiRequest(path, options);

  if (response.status === 204) {
    return null as unknown as T;
  }

  return (await response.json()) as T;
}

/** PDF など JSON 以外の本文を取る。認証とエラー処理は apiFetch と同じ */
export async function apiFetchBlob(path: string, options: ApiFetchOptions = {}): Promise<Blob> {
  const response = await apiRequest(path, options);
  return response.blob();
}

async function apiRequest(path: string, options: ApiFetchOptions): Promise<Response> {
  // ログインの失敗（401）で、保存済みの有効なトークンを消さないよう、ログインの要求には付けない
  const token = options.anonymous ? null : getToken();
  const headers = new Headers(options.headers || {});

  if (token && isSameOriginUrl(path) && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch (error) {
    // 呼び出し側の中断はそのまま伝える（通信障害として通知しない）
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new NetworkError(error);
  }

  // 応答を待つ間に別のトークンでログインし直していたら、古いトークンの 401 で新しいログインを消さない
  if (response.status === 401 && getToken() === token) {
    removeToken();
    if (!options.anonymous && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("riskarm:unauthorized"));
    }
  }

  if (!response.ok) {
    let errorData: unknown;
    try {
      errorData = await response.json();
    } catch {
      errorData = null;
    }

    // サーバのエラー応答は必ず { error } 形式
    let message = `サーバーが ${response.status} を返しました`;
    if (typeof errorData === "object" && errorData !== null && "error" in errorData) {
      const err = (errorData as { error: unknown }).error;
      if (typeof err === "string" && err.trim().length > 0) {
        message = err;
      } else if (err !== null && err !== undefined) {
        message = JSON.stringify(err);
      }
    }

    if (
      response.status === 403 &&
      typeof window !== "undefined" &&
      (errorData as { code?: unknown } | null)?.code === ADMIN_REQUIRED.code
    ) {
      window.dispatchEvent(new CustomEvent(ADMIN_REQUIRED_EVENT));
    }

    throw new ApiError(response.status, errorData, message);
  }

  return response;
}
