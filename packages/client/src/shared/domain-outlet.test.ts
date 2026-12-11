import { describe, expect, it } from "vitest";
import { domainBreadcrumbs, domainPaths } from "./domain-outlet";

const targets = (items: ReturnType<typeof domainBreadcrumbs>) => items.map((item) => item.to);

describe("domainBreadcrumbs", () => {
  it("ドメインの一覧、ドメイン、タブ、続く階層の順に並べる", () => {
    const items = domainBreadcrumbs({ id: 5, name: "example.com" }, "findings", {
      label: "題名",
    });
    expect(targets(items)).toEqual([
      "/domains",
      domainPaths.overview(5),
      domainPaths.findings(5),
      undefined,
    ]);
    expect(items[1]?.label).toBe("example.com");
  });

  it("タブを渡さなければタブの階層を置かない", () => {
    const items = domainBreadcrumbs(
      { id: 5, name: "example.com" },
      null,
      { label: "報告書", to: domainPaths.report(5) },
      { label: "設定" },
    );
    expect(targets(items)).toEqual([
      "/domains",
      domainPaths.overview(5),
      domainPaths.report(5),
      undefined,
    ]);
  });

  it("続く階層が無ければドメインを現在のページにする", () => {
    expect(targets(domainBreadcrumbs({ id: 5, name: "example.com" }, null))).toEqual([
      "/domains",
      undefined,
    ]);
  });

  it("ドメインの名前を読み込む間も階層の数とリンク先を変えない", () => {
    const loading = domainBreadcrumbs({ id: 5, name: undefined }, "scans", { label: "記録" });
    const loaded = domainBreadcrumbs({ id: 5, name: "example.com" }, "scans", { label: "記録" });
    expect(targets(loading)).toEqual(targets(loaded));
    expect(loading[1]?.label).not.toBe("");
  });
});
