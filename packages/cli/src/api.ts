import {
  ADMIN_REQUIRED,
  AUTHZ_NOT_SPLIT,
  LOCATION_NOT_SPLIT,
  READ_ONLY_TOKEN,
  SESSION_REQUIRED,
  VERSION_CONFLICT,
} from "@riskarm/shared";

export type QueryValue = string | number | boolean | undefined;

export type RequestOptions = {
  query?: Record<string, QueryValue>;
  /** JSON にして送る */
  json?: unknown;
  /** そのまま送る本文（ファイルのアップロード） */
  body?: RequestInit["body"];
  headers?: Record<string, string>;
};

/** サーバーが返したエラー。エージェントが次に何をすればよいか分かる文面にする */
export class RiskarmApiError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    readonly detail: string,
    readonly code?: string,
  ) {
    super(`${method} ${path} が ${status} を返しました: ${detail}${hintFor(status, code, detail)}`);
    this.name = "RiskarmApiError";
  }
}

/** サーバーの文面だけでは次の行動が分からないものに補足を付ける */
function hintFor(status: number, code: string | undefined, detail: string): string {
  switch (status) {
    case 400:
      return detail === AUTHZ_NOT_SPLIT || detail === LOCATION_NOT_SPLIT
        ? "（エンドポイントのファイルの authzSplit を true にして、先に送信してください）"
        : "";
    case 401:
      return "（RISKARM_TOKEN が無効か期限切れです。Riskarm の APIトークン画面で作成し直してください）";
    case 403:
      if (code === ADMIN_REQUIRED.code) {
        return "（管理者の権限を付けて作成した、管理者の APIトークンが必要です。それ以外はブラウザから操作してください）";
      }
      if (code === READ_ONLY_TOKEN.code) {
        return "（RISKARM_TOKEN が読み取り専用です。書き込むときは、読み取り専用にせずに作成した APIトークンを設定してください）";
      }
      return code === SESSION_REQUIRED.code ? "（ブラウザから操作してください）" : "";
    case 409:
      // 名前の重複などの 409 は、サーバーの文面だけで次の操作が分かる
      return code === VERSION_CONFLICT.code
        ? "（riskarm pull で最新の内容を取り込んでから、送信し直してください）"
        : "";
    default:
      return "";
  }
}

/** { error, code, issues, testItemIds, flowIds } の形のエラー本文を1行にする */
async function describeErrorBody(res: Response): Promise<{ detail: string; code?: string }> {
  const text = await res.text();
  try {
    const data = JSON.parse(text) as {
      error?: string;
      code?: string;
      issues?: { path?: (string | number)[]; message?: string }[];
      testItemIds?: unknown;
      flowIds?: unknown;
    };
    const issues = (data.issues ?? [])
      .map((issue) => `${issue.path?.join(".") || "(ボディ)"}: ${issue.message}`)
      .join("; ");
    // 紐づけられない診断項目と遷移フローを、指定から外せるよう示す
    const rejectedIds = (["testItemIds", "flowIds"] as const).map((key) => {
      const ids = data[key];
      return Array.isArray(ids) ? `${key}: ${ids.join(", ")}` : "";
    });
    return {
      detail: [data.error, issues, ...rejectedIds].filter(Boolean).join(" / ") || text,
      code: data.code,
    };
  } catch {
    // プロキシのエラー画面などの HTML を丸ごと返さない
    return { detail: text.slice(0, 500) || res.statusText };
  }
}

/** Riskarm の REST API を個人用 API トークンで呼ぶ */
export class RiskarmApi {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async request(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    // サブパス配信（https://example.com/riskarm など）でも壊れないよう、文字列として連結する
    const url = new URL(`${this.baseUrl.replace(/\/+$/, "")}${path}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    let body = options.body;
    if (options.json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.json);
    }

    let res: Response;
    try {
      // http から https への転送などでは fetch が Authorization を外し、トークンの誤りに見えるので転送しない
      res = await this.fetchImpl(new Request(url, { method, headers, body, redirect: "error" }));
    } catch (error) {
      // fetch の message は "fetch failed" だけで、接続拒否や証明書エラーなどの原因は cause にある
      const cause = (error as Error).cause;
      const reason = cause instanceof Error ? cause.message : String(cause ?? error);
      throw new Error(
        `${method} ${url.pathname} を送信できませんでした: ${(error as Error).message}（${reason}）。RISKARM_URL と接続先のサーバーを確認してください`,
        { cause: error },
      );
    }
    if (!res.ok) {
      const { detail, code } = await describeErrorBody(res);
      throw new RiskarmApiError(res.status, method, url.pathname, detail, code);
    }
    return res;
  }

  async json<T>(method: string, path: string, options?: RequestOptions): Promise<T> {
    const res = await this.request(method, path, options);
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      // プロキシのエラー画面などが 200 で返ると HTML になる
      throw new Error(
        `${method} ${path} の応答が JSON ではありません（${res.headers.get("Content-Type") ?? "Content-Type なし"}）: ${text.slice(0, 200)}。RISKARM_URL が Riskarm を指しているか確認してください`,
      );
    }
  }
}
