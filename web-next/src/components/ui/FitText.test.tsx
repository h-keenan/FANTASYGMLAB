import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FitText } from "./FitText";

describe("FitText", () => {
  it("never breaks inside a word", () => {
    const { getByTestId } = render(<FitText testId="v">Generational</FitText>);
    const el = getByTestId("v");
    expect(el.style.overflowWrap).toBe("normal");
    expect(el.style.wordBreak).toBe("keep-all");
  });
  it("steps down the ramp while the word overflows its tile", () => {
    const proto = HTMLElement.prototype;
    const sw = Object.getOwnPropertyDescriptor(proto, "scrollWidth");
    const cw = Object.getOwnPropertyDescriptor(proto, "clientWidth");
    Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => 100 });
    // Overflows at display, fits at headline.
    Object.defineProperty(proto, "scrollWidth", { configurable: true, get(this: HTMLElement) { return this.style.fontSize.includes("display") ? 150 : 90; } });
    try {
      const { getByTestId } = render(<FitText testId="v">Generational</FitText>);
      expect(getByTestId("v").dataset.fitStep).toBe("headline");
    } finally {
      if (sw) Object.defineProperty(proto, "scrollWidth", sw); else delete (proto as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(proto, "clientWidth", cw); else delete (proto as unknown as Record<string, unknown>).clientWidth;
    }
  });
});
