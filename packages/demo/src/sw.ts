import "./shims/buffer-global";
import { indexedDbStore } from "./key-value";
import { createDemoServer } from "./server";

// tsconfig はサーバーと同じ型（Workers）を使うので、Service Worker の型は使う分だけ宣言する
type ExtendableEvent = Event & { waitUntil(promise: Promise<unknown>): void };
type FetchEvent = ExtendableEvent & {
  request: Request;
  respondWith(response: Promise<Response>): void;
};
type ExtendableMessageEvent = ExtendableEvent & {
  data: unknown;
  ports: readonly MessagePort[];
};
declare const self: {
  location: { origin: string };
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  addEventListener(type: "message", listener: (event: ExtendableMessageEvent) => void): void;
};

const server = createDemoServer(indexedDbStore());

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/api/")) return;

  event.respondWith(
    server
      .fetch(event.request, {
        waitUntil: (promise) => event.waitUntil(promise),
        passThroughOnException: () => {},
        props: {},
      })
      .catch((error: unknown) => {
        console.error("[demo] リクエストを処理できませんでした:", error);
        return Response.json(
          { error: `デモのサーバーでエラーが発生しました: ${String(error)}` },
          { status: 500 },
        );
      }),
  );
});

/** 画面からの依頼。完了したら MessagePort で返信する */
self.addEventListener("message", (event) => {
  const reply = event.ports[0];
  const task =
    event.data === "reset" ? server.reset() : event.data === "claim" ? self.clients.claim() : null;
  if (!task) return;
  event.waitUntil(
    task.then(
      () => reply?.postMessage({ ok: true }),
      (error: unknown) => {
        console.error(`[demo] ${String(event.data)} に失敗しました:`, error);
        reply?.postMessage({ ok: false, error: String(error) });
      },
    ),
  );
});
