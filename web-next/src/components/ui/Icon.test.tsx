import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Icon } from "@/components/ui/Icon";
import { ICON_NAMES } from "@/lib/iconNames";

describe("Icon", () => {
  it("draws every name from the shared path table on the 24 grid", () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector("svg")!;
      expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg.getAttribute("data-icon")).toBe(name);
      expect(svg.querySelectorAll("path,circle").length).toBeGreaterThan(0);
      unmount();
    }
  });
  it("uses currentColor, the 1.75 round stroke and the md token by default", () => {
    const { container } = render(<Icon name="chevron-right" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("stroke-width")).toBe("1.75");
    expect(svg.getAttribute("stroke-linecap")).toBe("round");
    expect(svg.getAttribute("stroke-linejoin")).toBe("round");
    expect(svg.getAttribute("width")).toBe("20");
  });
  it("maps size tokens and falls back to md for a pixel size that is not a token", () => {
    expect(render(<Icon name="check" size="sm" />).container.querySelector("svg")!.getAttribute("width")).toBe("16");
    expect(render(<Icon name="check" size="lg" />).container.querySelector("svg")!.getAttribute("width")).toBe("24");
    expect(render(<Icon name="check" size={16} />).container.querySelector("svg")!.getAttribute("height")).toBe("16");
  });
  it("is decorative by default and an image only when labelled", () => {
    const hidden = render(<Icon name="close" />).container.querySelector("svg")!;
    expect(hidden.getAttribute("aria-hidden")).toBe("true");
    expect(hidden.getAttribute("focusable")).toBe("false");
    expect(hidden.getAttribute("role")).toBeNull();
    const named = render(<Icon name="close" aria-label="Close" />).container.querySelector("svg")!;
    expect(named.getAttribute("role")).toBe("img");
    expect(named.getAttribute("aria-label")).toBe("Close");
    expect(named.getAttribute("aria-hidden")).toBeNull();
  });
  it("fills dot-style elements with currentColor", () => {
    const { container } = render(<Icon name="dot" />);
    expect(container.querySelector("circle")!.getAttribute("fill")).toBe("currentColor");
  });
});
