import { describe, expect, it } from "vitest";
import {
  endpointOptionLabel,
  normalizeEndpointPath,
  normalizeOrigin,
  templatizeIdSegments,
  toStoredOrigin,
} from "./endpoint-path";

describe("normalizeEndpointPath", () => {
  it.each([
    ["/users/:id", "/users/{id}"],
    ["/users/:userId/posts/:postId", "/users/{userId}/posts/{postId}"],
    ["/search?q=1#top", "/search"],
    ["/api/users/", "/api/users"],
    ["//api///users", "/api/users"],
    ["api/users", "/api/users"],
    ["/", "/"],
    ["", "/"],
    ["  /a  ", "/a"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeEndpointPath(input)).toBe(expected);
  });
});

describe("templatizeIdSegments", () => {
  it("数値と UUID のセグメントを重複しない名前のパラメータにする", () => {
    expect(templatizeIdSegments("/users/123/orders/550e8400-e29b-41d4-a716-446655440000")).toBe(
      "/users/{id}/orders/{id2}",
    );
  });

  it("既存のパラメータ名と衝突させない", () => {
    expect(templatizeIdSegments("/users/{id}/posts/42")).toBe("/users/{id}/posts/{id2}");
  });

  it("英字を含むセグメントはそのまま", () => {
    expect(templatizeIdSegments("/v2/items/abc123")).toBe("/v2/items/abc123");
  });
});

describe("endpointOptionLabel", () => {
  it("空のオリジンはドメインのオリジンで補い、読めない URL はそのまま使う", () => {
    const endpoint = { method: "GET", origin: "", path: "/a" };
    expect(endpointOptionLabel(endpoint, "https://example.com/app")).toBe(
      "GET https://example.com/a",
    );
    expect(endpointOptionLabel(endpoint, "example.com")).toBe("GET example.com/a");
    expect(endpointOptionLabel({ ...endpoint, origin: "https://api.example.com" }, "")).toBe(
      "GET https://api.example.com/a",
    );
  });
});

describe("toStoredOrigin", () => {
  it("ドメインの URL と同じオリジンは空文字にし、違うものはそのまま", () => {
    expect(toStoredOrigin("https://example.com", "https://EXAMPLE.com/app")).toBe("");
    expect(toStoredOrigin("https://api.example.com", "https://example.com")).toBe(
      "https://api.example.com",
    );
    expect(toStoredOrigin("", "")).toBe("");
    expect(toStoredOrigin("https://example.com", "example.com")).toBe("https://example.com");
  });
});

describe("normalizeOrigin", () => {
  it("スキームとホストを小文字にし、既定ポートとパスを除く", () => {
    expect(normalizeOrigin("HTTPS://API.Example.COM:443/v1?x=1")).toBe("https://api.example.com");
  });

  it("既定以外のポートは残す", () => {
    expect(normalizeOrigin("http://localhost:8080/")).toBe("http://localhost:8080");
  });

  it("http(s) でなければ null", () => {
    expect(normalizeOrigin("ftp://example.com")).toBeNull();
    expect(normalizeOrigin("example.com")).toBeNull();
  });
});
