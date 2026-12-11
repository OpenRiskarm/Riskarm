import { describe, expect, it } from "vitest";
import { currentNavItem } from "./layout-nav";

const ITEMS = [
  { to: "/users/7/findings" },
  { to: "/users/7/test-items" },
  { to: "/domains", matchChildren: true },
  { to: "/findings", matchChildren: true },
  { to: "/templates", matchChildren: true },
  { to: "/users" },
  { to: "/admin/deleted-items", matchChildren: true },
];

describe("currentNavItem", () => {
  it.each([
    ["/domains", "/domains"],
    ["/domains/5/tests", "/domains"],
    ["/domains/5/findings/add", "/domains"],
    ["/findings", "/findings"],
    ["/findings/12/unknown", "/findings"],
    ["/templates/3/edit", "/templates"],
    ["/users/7/findings", "/users/7/findings"],
    ["/users", "/users"],
    ["/admin/deleted-items/domains", "/admin/deleted-items"],
  ])("%s では %s の項目を現在地にする", (pathname, expected) => {
    expect(currentNavItem(pathname, ITEMS)?.to).toBe(expected);
  });

  it.each(["/findings/12", "/findings/12/edit", "/findings/12/history"])(
    "ドメイン配下の Finding の画面（%s）ではドメインを現在地にする",
    (pathname) => {
      expect(currentNavItem(pathname, ITEMS)?.to).toBe("/domains");
    },
  );

  it.each(["/users/create", "/users/9/api-tokens", "/account/password"])(
    "配下を含めない項目の下の画面（%s）ではどの項目も現在地にしない",
    (pathname) => {
      expect(currentNavItem(pathname, ITEMS)).toBeUndefined();
    },
  );
});
