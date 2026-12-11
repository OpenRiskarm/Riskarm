import { act, screen } from "@testing-library/react";
import { useQueryState } from "nuqs";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/test-utils";
import { PanelLink } from "../components/panel-link";

let setSearch: (value: string) => Promise<URLSearchParams>;

const List: React.FC = () => {
  const [, set] = useQueryState("q", { defaultValue: "" });
  setSearch = set;
  return (
    <PanelLink param="item" id={3}>
      項目
    </PanelLink>
  );
};

describe("usePanelHref", () => {
  it("nuqs で検索の条件を変えた後も、パネルを開くリンクに条件を残す", async () => {
    renderWithProviders(<List />, { route: "/items?page=2" });

    await act(() => setSearch("sql"));

    const href = new URL(
      screen.getByRole("link", { name: "項目" }).getAttribute("href") ?? "",
      location.origin,
    );
    expect(Object.fromEntries(href.searchParams)).toEqual({ page: "2", q: "sql", item: "3" });
  });
});
