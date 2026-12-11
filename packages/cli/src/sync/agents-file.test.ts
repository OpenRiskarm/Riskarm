import type { RouteSummary } from "@riskarm/shared";
import { describe, expect, it } from "vitest";
import { setupSync } from "../test/sync-harness";
import { AGENTS_FILE } from "./agents-file";
import { FIELD_DESCRIPTIONS } from "./fields";
import { kinds } from "./kinds";

describe("同期先の AGENTS.md", () => {
  it("すべての種類のすべての項目に説明がある", () => {
    for (const kind of kinds) {
      const fields = [...kind.meta, ...Object.keys(kind.body), ...kind.readOnly];
      expect(Object.keys(FIELD_DESCRIPTIONS[kind.name] ?? {}).sort(), kind.name).toEqual(
        [...fields].sort(),
      );
    }
  });

  it("案内する API は、サーバーのルートにある", async () => {
    const { api } = await setupSync();
    const routes = await api.json<RouteSummary[]>("GET", "/api/routes");
    const patterns = routes.map(
      (route) => new RegExp(`^${route.method} ${route.path.replace(/:[^/]+/g, "[^/]+")}$`),
    );
    const mentioned = [
      ...new Set(AGENTS_FILE.match(/\b(GET|POST|PUT|PATCH|DELETE) \/api\/[^\s`?]+/g)),
    ];
    expect(mentioned.length).toBeGreaterThan(0);
    for (const call of mentioned) {
      expect(
        patterns.some((pattern) => pattern.test(call)),
        call,
      ).toBe(true);
    }
  });
});
