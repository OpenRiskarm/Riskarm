import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OneLineList } from "./one-line-list";

describe("OneLineList", () => {
  it("先頭の 1 件と残りの件数を書き、全件を title と読み上げで示す", () => {
    const { container } = render(<OneLineList items={["GET /a", "POST /b", "PUT /c"]} />);
    const root = container.firstElementChild;
    expect(root).toHaveAttribute("title", "GET /a\nPOST /b\nPUT /c");
    expect(root).toHaveTextContent("GET /a+2、POST /b、PUT /c");
  });

  it("1 件なら件数を書かず、0 件なら何も描かない", () => {
    expect(render(<OneLineList items={["GET /a"]} />).container).toHaveTextContent(/^GET \/a$/);
    expect(render(<OneLineList items={[]} />).container).toBeEmptyDOMElement();
  });
});
