import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Facts } from "./Facts";

describe("Facts", () => {
  it("keeps the plain text reading the same and draws a dot on every fact after the first", () => {
    const { container } = render(<Facts text="Rank 2 · W3 · 700.0 PF" />);
    expect(container.textContent?.replace(/ /g, " ")).toBe("Rank 2 · W3 · 700.0 PF");
    const facts = container.querySelectorAll(".fact");
    expect(facts).toHaveLength(3);
    expect(facts[0].hasAttribute("data-dot")).toBe(false);
    expect(facts[1].hasAttribute("data-dot")).toBe(true);
    expect(facts[2].hasAttribute("data-dot")).toBe(true);
  });
  it("keeps a short fact whole with non-breaking spaces", () => {
    const { container } = render(<Facts text="650.5 PA · Rank 2" />);
    expect(container.querySelectorAll(".fact")[0].textContent).toBe("650.5 PA");
  });
  it("leaves a line with no separator as plain text", () => {
    const { container } = render(<Facts text="Nothing here" />);
    expect(container.querySelector(".facts")).toBeNull();
  });
});
