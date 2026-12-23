import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HighlightTarget } from "./HighlightTarget";

const LAYOUT_PROPS = ["border", "borderWidth", "padding", "margin", "width", "height", "position"];

function snapshot(active: boolean) {
  const { container } = render(
    <HighlightTarget active={active}>
      <span>row</span>
    </HighlightTarget>,
  );
  const wrapper = container.firstElementChild as HTMLElement;
  return { wrapper, count: container.querySelectorAll("*").length };
}

describe("HighlightTarget", () => {
  it("toggling highlight adds no layout style, class, or elements", () => {
    const off = snapshot(false);
    const on = snapshot(true);
    expect(on.count).toBe(off.count);
    expect(on.wrapper.className).toBe(off.wrapper.className);
    for (const prop of LAYOUT_PROPS) {
      expect(on.wrapper.style.getPropertyValue(prop)).toBe(off.wrapper.style.getPropertyValue(prop));
    }
    expect(on.wrapper.style.outline).not.toBe("");
    expect(off.wrapper.style.outline).toBe("");
  });
});
