import { type EndpointParameter, EndpointSource } from "@riskarm/shared";
import { ExclusionCounter } from "../../../shared/components/import-wizard/types";
import { type ConcreteRequest, fromConcreteRequests } from "./concrete-requests";
import type { EndpointImporter } from "./types";

const childText = (item: Element, tag: string): string =>
  item.getElementsByTagName(tag)[0]?.textContent?.trim() ?? "";

/** 生のリクエスト（HTTP/1.x のテキスト）。Burp は既定で base64 にして書き出す */
function rawRequest(item: Element): string {
  const element = item.getElementsByTagName("request")[0];
  const text = element?.textContent ?? "";
  if (element?.getAttribute("base64") !== "true") return text;
  // atob は1バイト1文字の文字列を返すので、UTF-8 として読み直す
  const bytes = Uint8Array.from(atob(text.trim()), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function formParameters(raw: string): EndpointParameter[] {
  const [head = "", body = ""] = raw.split(/\r?\n\r?\n/, 2);
  if (!/^content-type:\s*application\/x-www-form-urlencoded/im.test(head) || !body) return [];
  return [...new Set(new URLSearchParams(body.trim()).keys())].map((name) => ({
    name,
    in: "body" as const,
    required: false,
  }));
}

/** 読めない item は除外の理由を返す */
function toRequest(item: Element): ConcreteRequest | string {
  let raw: string;
  try {
    raw = rawRequest(item);
  } catch (error) {
    console.warn("Burp の request をデコードできません", error);
    return "リクエストをデコードできない";
  }
  const [method, target] = raw.split(/\r?\n/, 1)[0]?.split(" ") ?? [];
  if (!method || !target) return "リクエスト行を読めない";
  // リクエスト行は通常パスだけ（プロキシ向けの絶対形式なら URL がそのまま入る）
  const port = childText(item, "port");
  const origin = `${childText(item, "protocol")}://${childText(item, "host")}${port ? `:${port}` : ""}`;
  const url = target.startsWith("/") ? `${origin}${target}` : target;
  return { method, url, mimeType: childText(item, "mimetype"), parameters: formParameters(raw) };
}

export const burpImporter: EndpointImporter = {
  id: EndpointSource.BURP,
  label: "Burp Suite XML",
  accept: ".xml",
  detect: (text) => /<items[\s>][\s\S]*<item>/.test(text.slice(0, 5000)),
  parse: async (text) => {
    const document = new DOMParser().parseFromString(text, "application/xml");
    const parseError = document.getElementsByTagName("parsererror")[0];
    if (parseError) {
      throw new Error(`Burp Suite の XML を読み取れません: ${parseError.textContent?.trim()}`);
    }
    const excluded = new ExclusionCounter();
    const requests = [...document.getElementsByTagName("item")].flatMap((item) => {
      const request = toRequest(item);
      if (typeof request !== "string") return [request];
      excluded.add(request, item.outerHTML.slice(0, 200));
      return [];
    });
    return fromConcreteRequests(requests, EndpointSource.BURP, excluded);
  },
};
