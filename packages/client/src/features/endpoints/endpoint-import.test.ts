import { describe, expect, it } from "vitest";
import { mergeByStoredKey } from "./endpoint-import";

describe("mergeByStoredKey", () => {
  it("ドメインの URL と同じオリジンの行を空のオリジンの行にまとめ、パラメータを和集合にする", () => {
    const base = { method: "POST", path: "/login", description: "", source: "postman" as const };
    expect(
      mergeByStoredKey(
        [
          { ...base, origin: "", parameters: [{ name: "user", in: "body", required: false }] },
          {
            ...base,
            origin: "https://app.example.com",
            parameters: [{ name: "x", in: "query", required: false }],
          },
          { ...base, origin: "https://api.example.com", parameters: [] },
        ],
        "https://app.example.com/",
      ),
    ).toEqual([
      {
        ...base,
        origin: "",
        parameters: [
          { name: "user", in: "body", required: false },
          { name: "x", in: "query", required: false },
        ],
      },
      { ...base, origin: "https://api.example.com", parameters: [] },
    ]);
  });
});
