import { describe, expect, it, vi } from "vitest";
import { burpImporter } from "./burp";
import burpXml from "./fixtures/burp-items.xml?raw";
import petstoreYaml from "./fixtures/petstore-oas3.yaml?raw";
import postmanJson from "./fixtures/postman-v2.1.json?raw";
import harJson from "./fixtures/sample.har?raw";
import swaggerJson from "./fixtures/swagger2.json?raw";
import { harImporter } from "./har";
import { type EndpointImporter, endpointImporters } from "./index";
import { openApiImporter } from "./openapi";
import { postmanImporter } from "./postman";

const rowsOf = async (importer: EndpointImporter, text: string) =>
  (await importer.parse(text)).rows;

const detected = (text: string) => endpointImporters.find((importer) => importer.detect(text))?.id;

describe("自動判定", () => {
  it.each([
    [petstoreYaml, "openapi"],
    [swaggerJson, "openapi"],
    [harJson, "har"],
    [postmanJson, "postman"],
    [burpXml, "burp"],
  ])("%#: %s", (text, id) => {
    expect(detected(text)).toBe(id);
  });

  it("どの形式でもない内容は判定しない", () => {
    expect(detected("name,url\nexample.com,https://example.com")).toBeUndefined();
  });
});

describe("openApiImporter", () => {
  it("OAS3 の servers の変数を既定値で埋め、パスの前置きと $ref のパラメータ・本文を読む", async () => {
    const endpoints = await rowsOf(openApiImporter, petstoreYaml);
    expect(endpoints).toEqual([
      {
        origin: "https://api.example.com",
        method: "GET",
        path: "/v1/pets",
        description: "ペット一覧",
        parameters: [{ name: "limit", in: "query", required: false }],
        source: "openapi",
      },
      {
        origin: "https://api.example.com",
        method: "POST",
        path: "/v1/pets",
        description: "createPet",
        parameters: [
          { name: "name", in: "body", required: true },
          { name: "tag", in: "body", required: false },
        ],
        source: "openapi",
      },
      expect.objectContaining({
        method: "GET",
        path: "/v1/pets/{petId}",
        parameters: [{ name: "petId", in: "path", required: true }],
      }),
      expect.objectContaining({
        method: "DELETE",
        path: "/v1/pets/{petId}",
        description: "",
        parameters: [
          { name: "X-Request-Id", in: "header", required: true },
          { name: "petId", in: "path", required: true },
        ],
      }),
    ]);
  });

  it("Swagger 2.0 の host と basePath を使い、formData を本文のパラメータにする", async () => {
    expect(await rowsOf(openApiImporter, swaggerJson)).toEqual([
      {
        origin: "https://legacy.example.com:8443",
        method: "PUT",
        path: "/api/users/{id}",
        description: "利用者更新",
        parameters: [
          { name: "id", in: "path", required: true },
          { name: "nickname", in: "body", required: false },
        ],
        source: "openapi",
      },
    ]);
  });

  it("定義として読めない内容は理由付きで失敗する", async () => {
    await expect(openApiImporter.parse("openapi: [")).rejects.toThrow(/読み取れません/);
  });
});

describe("harImporter", () => {
  it("静的リソースと http(s) 以外を除き、ID のセグメントをまとめてクエリを統合する", async () => {
    expect(await rowsOf(harImporter, harJson)).toEqual([
      {
        origin: "https://app.example.com",
        method: "GET",
        path: "/api/items/{id}",
        description: "",
        parameters: [
          { name: "sort", in: "query", required: false },
          { name: "page", in: "query", required: false },
        ],
        source: "har",
      },
      {
        origin: "https://auth.example.com",
        method: "POST",
        path: "/login",
        description: "",
        parameters: [
          { name: "user", in: "body", required: false },
          { name: "pass", in: "body", required: false },
        ],
        source: "har",
      },
    ]);
  });

  it("除外した件数を理由ごとに返す", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await harImporter.parse(harJson)).excluded).toEqual([
      { reason: "静的リソース", count: 2 },
      { reason: "http(s) 以外の URL", count: 1 },
    ]);
  });

  it("log.entries が無ければ失敗する", async () => {
    await expect(harImporter.parse('{"log":{}}')).rejects.toThrow("log.entries");
  });
});

describe("burpImporter", () => {
  it("base64 のリクエストからメソッドとパスを読み、フォームの本文をパラメータにする", async () => {
    expect(await rowsOf(burpImporter, burpXml)).toEqual([
      {
        origin: "https://shop.example.com:8443",
        method: "GET",
        path: "/shop/orders/{id}",
        description: "",
        parameters: [{ name: "expand", in: "query", required: false }],
        source: "burp",
      },
      {
        origin: "https://shop.example.com:8443",
        method: "POST",
        path: "/shop/cart",
        description: "",
        parameters: [
          { name: "sku", in: "body", required: false },
          { name: "qty", in: "body", required: false },
        ],
        source: "burp",
      },
    ]);
  });

  it("XML として読めなければ失敗する", async () => {
    await expect(burpImporter.parse("<items><item>")).rejects.toThrow(/XML を読み取れません/);
  });
});

describe("postmanImporter", () => {
  it("フォルダを平らにし、変数を解決し、解決できない先頭の変数はオリジンとみなす", async () => {
    expect(await rowsOf(postmanImporter, postmanJson)).toEqual([
      {
        origin: "https://api.example.com",
        method: "GET",
        path: "/v2/users/{userId}",
        description: "利用者詳細",
        parameters: [{ name: "verbose", in: "query", required: false }],
        source: "postman",
      },
      {
        origin: "",
        method: "POST",
        path: "/posts/{postId}/comments",
        description: "投稿作成",
        parameters: [{ name: "body", in: "body", required: false }],
        source: "postman",
      },
      {
        origin: "https://status.example.com",
        method: "HEAD",
        path: "/health",
        description: "Health",
        parameters: [],
        source: "postman",
      },
    ]);
  });
});

describe("インポートできない値の扱い", () => {
  it("Postman のホストに未解決の変数があれば、オリジンを空にしてパスだけを残す", async () => {
    const collection = JSON.stringify({
      info: { schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
      item: [
        { name: "a", request: { method: "GET", url: "https://{{host}}/api/users" } },
        { name: "b", request: { method: "GET", url: "{{scheme}}://{{host}}/x" } },
        { name: "c", request: { method: "GET", url: "api.{{env}}.example.com/y" } },
        { name: "d", request: { method: "GET", url: "{{host}}:{{port}}/z" } },
        { name: "e", request: { method: "GET", url: "localhost:{{port}}/w" } },
      ],
    });
    const endpoints = await rowsOf(postmanImporter, collection);
    expect(endpoints.map((e) => [e.origin, e.path])).toEqual([
      ["", "/api/users"],
      ["", "/x"],
      ["", "/y"],
      ["", "/z"],
      ["", "/w"],
    ]);
  });

  it("エンドポイントを表さないリクエスト行は除き、プロトコル相対の URL はパスにしない", async () => {
    const har = JSON.stringify({
      log: {
        entries: [
          { request: { method: "OPTIONS", url: "*" }, response: { content: {} } },
          { request: { method: "GET", url: "//cdn.example.com/api/a" }, response: { content: {} } },
        ],
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await rowsOf(harImporter, har)).map((e) => [e.origin, e.path])).toEqual([]);
    expect(console.warn).toHaveBeenCalled();
  });

  it("OpenAPI のプロトコル相対の server は https のオリジンにし、schemes の無い Swagger はオリジンを空にする", async () => {
    const oas = `openapi: 3.0.0
info: { title: t, version: "1" }
servers: [{ url: "//api.example.com/v1" }]
paths: { /a: { get: {} } }`;
    expect(await rowsOf(openApiImporter, oas)).toEqual([
      expect.objectContaining({ origin: "https://api.example.com", path: "/v1/a" }),
    ]);
    const swagger = `swagger: "2.0"
info: { title: t, version: "1" }
host: api.example.com
basePath: /v2
paths: { /b: { get: {} } }`;
    expect(await rowsOf(openApiImporter, swagger)).toEqual([
      expect.objectContaining({ origin: "", path: "/v2/b" }),
    ]);
  });
});

describe("除外の理由と上書き", () => {
  const burpItem = (request: string, mimetype: string, path: string) =>
    `<item>
    <host>shop.example.com</host><port>443</port><protocol>https</protocol>
    <mimetype>${mimetype}</mimetype>
    <request base64="true"><![CDATA[${request}]]></request>
  </item>`.replace("PATH", path);

  it("Burp は静的リソースとデコードできない item だけを除き、ほかはインポートする", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const encode = (line: string) => btoa(`${line}\r\nHost: shop.example.com\r\n\r\n`);
    const xml = `<?xml version="1.0"?><items burpVersion="2024.1">
      ${burpItem(encode("GET /app.js HTTP/1.1"), "script", "")}
      ${burpItem(encode("GET /logo HTTP/1.1"), "PNG", "")}
      ${burpItem("%%%not-base64%%%", "JSON", "")}
      ${burpItem(encode("GET /api/items HTTP/1.1"), "JSON", "")}
    </items>`;
    const parsed = await burpImporter.parse(xml);
    expect(parsed.rows.map((e) => e.path)).toEqual(["/api/items"]);
    expect(parsed.excluded).toEqual([
      { reason: "リクエストをデコードできない", count: 1 },
      { reason: "静的リソース", count: 2 },
    ]);
  });

  it("OpenAPI の解決できない $ref のパスと操作を除き、操作・パスの servers で上書きする", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const parsed = await openApiImporter.parse(`openapi: 3.0.0
info: { title: t, version: "1" }
servers: [{ url: "https://api.example.com/v1" }]
paths:
  /a: { $ref: "#/components/pathItems/missing" }
  /b:
    servers: [{ url: "https://b.example.com" }]
    get: { $ref: "#/nope" }
    post: {}
    put:
      servers: [{ url: "https://put.example.com/x" }]
  /c:
    get: {}
`);
    expect(parsed.rows.map((e) => `${e.method} ${e.origin}${e.path}`)).toEqual([
      "PUT https://put.example.com/x/b",
      "POST https://b.example.com/b",
      "GET https://api.example.com/v1/c",
    ]);
    expect(parsed.excluded).toEqual([{ reason: "参照を解決できない", count: 2 }]);
  });

  it("HAR は先頭の log で判定する（長い先頭の後に entries があっても）", () => {
    const har = `{"log": {"creator": {"name": "${"x".repeat(5000)}"}, "entries": []}}`;
    expect(harImporter.detect(har)).toBe(true);
    expect(harImporter.detect('{"info": {"log": 1}}')).toBe(false);
  });

  it("Postman の URL が空の項目を除き、文字列の host とフォルダの変数を使う", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const parsed = await postmanImporter.parse(
      JSON.stringify({
        info: { schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
        variable: [{ key: "base", value: "https://outer.example.com" }],
        item: [
          { name: "empty", request: { method: "GET", url: "" } },
          {
            name: "f",
            variable: [{ key: "base", value: "https://inner.example.com" }],
            item: [{ name: "in", request: { method: "GET", url: "{{base}}/x" } }],
          },
          {
            name: "host",
            request: {
              method: "GET",
              url: { protocol: "https", host: "str.example.com", path: ["y"] },
            },
          },
        ],
      }),
    );
    expect(parsed.rows.map((e) => `${e.origin}${e.path}`)).toEqual([
      "https://inner.example.com/x",
      "https://str.example.com/y",
    ]);
    expect(parsed.excluded).toEqual([{ reason: "URL が無い", count: 1 }]);
  });
});
