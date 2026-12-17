import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { fillColor } from "@/components/SnapshotTile";

describe("FillBar tone floors at amber (no red)", () => {
  it("boundaries", () => {
    expect(fillColor(0)).toBe("var(--color-warning)");
    expect(fillColor(0.33)).toBe("var(--color-warning)");
    expect(fillColor(0.34)).toBe("var(--color-warning)");
    expect(fillColor(0.66)).toBe("var(--color-warning)");
    expect(fillColor(0.67)).toBe("var(--color-success)");
    expect(fillColor(1)).toBe("var(--color-success)");
  });
  it("never returns danger for any fill", () => {
    for (let f = -0.5; f <= 1.5; f += 0.01) expect(fillColor(f)).not.toContain("danger");
  });
  it("low-band css rules never use the danger colour", () => {
    const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
    const rules = css.match(/[^{}]*--low[^{}]*\{[^}]*\}/g) ?? [];
    const bandRules = rules.filter((r) => /value-ring--low|pqv-percentile--low|pqv-sub-rating-chip--low|pe-badge--low|sr-fill--low|sr-pct--low|sim-pct-fill--low/.test(r));
    expect(bandRules.length).toBeGreaterThanOrEqual(7);
    for (const r of bandRules) expect(r).not.toContain("--color-danger");
  });
});
