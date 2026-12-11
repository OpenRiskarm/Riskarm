import { type ExecutionContext, Hono } from "hono";
import type { Database } from "sql.js";
import type { AppEnv } from "../../server/src/app";
import serverApp from "../../server/src/index";
import { createD1 } from "./d1";
import { openDatabase } from "./database";
import type { KeyValueStore } from "./key-value";
import { KeyValueStorageAdapter } from "./storage";

const DATABASE_KEY = "database";
const SECRETS_KEY = "secrets";

type Secrets = Pick<AppEnv["Bindings"], "JWT_SECRET" | "ATTACHMENT_SIGNING_KEY">;
type State = { db: Database; env: AppEnv["Bindings"] };

const randomSecret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

const totalChanges = (db: Database) => Number(db.exec("SELECT total_changes()")[0].values[0][0]);

/**
 * Service Worker が受けたリクエストからは Content-Length が読めず、Request の生成でも設定できない。
 * scan-run のアップロードは Content-Length を必須にしているので、本文を読んでから、読み取るヘッダを差し替える
 */
async function withContentLength(request: Request): Promise<Request> {
  if (request.method === "GET" || request.method === "HEAD") return request;
  const body = await request.arrayBuffer();
  const headers = new Headers(request.headers);
  headers.set("content-length", String(body.byteLength));
  const copy = new Request(request.url, { method: request.method, headers, body });
  Object.defineProperty(copy, "headers", { value: headers });
  return copy;
}

/** サーバー（packages/server）を、sql.js の DB とキー値ストアの上で動かす */
export function createDemoServer(kv: KeyValueStore) {
  const storage = new KeyValueStorageAdapter(kv);
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      c.set("storage", storage);
      await next();
    })
    .route("/", serverApp);

  let state: Promise<State> | undefined;
  // 読み込みに失敗したら、次のリクエストで読み込み直す
  const replaceState = (next: Promise<State>) => {
    state = next;
    next.catch(() => {
      if (state === next) state = undefined;
    });
    return next;
  };

  // 保存と初期化は1つずつ順に実行する。初期化の後に、古い DB の保存が実行されないようにするため
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task);
    // 失敗は result を待つ呼び出し元に返す。キューは次の処理を続ける
    queue = result.catch(() => {});
    return result;
  };

  // リクエストが書き込んだ DB を保存する。export はキューで実行するときに行い、それまでの変更も含める。
  // 初期化や保存の失敗で DB が置き換わっていれば、変更は保存できないので失敗にする
  const save = (loaded: Promise<State>) =>
    enqueue(async () => {
      if (state !== loaded) {
        throw new Error(
          "保存する前にデモのデータが初期化されたか、保存に失敗したため、変更を保存できませんでした",
        );
      }
      const { db } = await loaded;
      await kv.set(DATABASE_KEY, db.export());
    });

  async function load(): Promise<State> {
    const [snapshot, saved] = await Promise.all([
      kv.get<Uint8Array>(DATABASE_KEY),
      kv.get<Secrets>(SECRETS_KEY),
    ]);
    const db = await openDatabase(snapshot);
    // 新しく作った DB と、未適用の migration を適用した DB を保存する
    if (totalChanges(db) > 0) await kv.set(DATABASE_KEY, db.export());

    let secrets = saved;
    if (!secrets) {
      secrets = { JWT_SECRET: randomSecret(), ATTACHMENT_SIGNING_KEY: randomSecret() };
      await kv.set(SECRETS_KEY, secrets);
    }
    const env = { DB: createD1(db), ...secrets } as unknown as AppEnv["Bindings"];
    return { db, env };
  }

  return {
    /** 行が変わったリクエストは、保存してから応答を返す。Service Worker は待機中に止められることがあるため */
    async fetch(request: Request, ctx: ExecutionContext): Promise<Response> {
      const loaded = state ?? replaceState(load());
      const { db, env } = await loaded;
      const before = totalChanges(db);
      const response = await app.fetch(await withContentLength(request), env, ctx);
      if (totalChanges(db) !== before) {
        try {
          await save(loaded);
        } catch (error) {
          // 保存できなかった変更はメモリにだけ残る。次のリクエストで、保存した内容から開き直す
          if (state === loaded) {
            state = undefined;
            db.close();
          }
          throw error;
        }
      }
      return response;
    },

    /** 保存したデータと secret を消し、最初の状態の DB を作り直す */
    reset: () =>
      enqueue(async () => {
        const previous = state;
        // 初期化の間に届いたリクエストも、初期化した後の DB を使う
        await replaceState(
          (async () => {
            // 前の読み込みが保存先に書き終えてから消す。
            // 読み込みに失敗していた場合は閉じる DB がない。失敗はそのときのリクエストに返している
            (await previous?.catch(() => undefined))?.db.close();
            await kv.clear();
            return load();
          })(),
        );
      }),
  };
}
