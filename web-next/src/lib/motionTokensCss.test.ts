import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { EASE, ENTER, MOTION_MS, REDUCED_FADE_MS, SPRING, easeCss, springLinear } from "./motion";

const root = path.resolve(__dirname, "..");
const globals = readFileSync(path.join(root, "app/globals.css"), "utf8");
const sheetCss = readFileSync(path.join(root, "components/ui/ui.css"), "utf8");

describe("motion tokens (globals.css mirrors lib/motion.ts)", () => {
  it("defines the four durations and three named easings", () => {
    expect(globals).toContain(`--motion-instant: ${MOTION_MS.instant}ms;`);
    expect(globals).toContain(`--motion-standard: ${MOTION_MS.fast}ms;`);
    expect(globals).toContain(`--motion-base: ${MOTION_MS.base}ms;`);
    expect(globals).toContain(`--motion-emphasized: ${MOTION_MS.emphasized}ms;`);
    expect(globals).toContain(`--ease-emphasized: ${easeCss("emphasized")};`);
    expect(globals).toContain(`--ease-out: ${easeCss("out")};`);
    expect(globals).toContain("--ease-standard: var(--ease-in-out);");
    expect(globals).toContain("--ease-exit: var(--ease-in);");
    expect(easeCss("standard")).toBe("cubic-bezier(0.4, 0, 0.2, 1)");
    expect(EASE.exit).toEqual([0.4, 0, 1, 1]);
  });

  it("route / tab content rises 6px and fades with transform + opacity only", () => {
    const block = globals.slice(globals.indexOf("@keyframes route-fade"), globals.indexOf("@media (prefers-reduced-motion: reduce)", globals.indexOf("@keyframes route-fade")));
    expect(block).toContain("translate3d(0, var(--motion-rise), 0)");
    expect(block).toContain("var(--motion-standard)");
    expect(block).not.toMatch(/\b(height|width|top|left|margin)\b\s*:/);
    expect(globals).toContain("--motion-rise: 6px;");
  });

  it("cards and rows press to .98 with a highlight, and reduced motion drops the shrink", () => {
    expect(globals).toContain("--press-scale-card: 0.98;");
    expect(globals).toMatch(/\[data-press="card"\]:not\(\[data-no-press\]\):active \{[^}]*scale: var\(--press-scale-card\)/);
    expect(globals).toContain(":root { --press-scale-card: 1; }");
  });

  it("the sheet has enter AND exit keyframes (phone bottom, dialog, desktop side) and a fading scrim, all off under reduced motion", () => {
    for (const name of ["ui-sheet-rise", "ui-sheet-drop", "ui-sheet-pop", "ui-sheet-pop-out", "ui-sheet-slide-in", "ui-sheet-slide-out", "ui-scrim-in", "ui-scrim-out"]) {
      expect(sheetCss).toContain(`@keyframes ${name}`);
    }
    expect(sheetCss).toMatch(/@media \(min-width: 1024px\) \{[^@]*justify-content: flex-end/);
    expect(sheetCss).toContain('.ui-sheet-backdrop[data-presence="exiting"] .ui-sheet');
    const reduced = sheetCss.slice(sheetCss.lastIndexOf("@media (prefers-reduced-motion: reduce)", sheetCss.indexOf("/* ---------- ConfirmInPlace")));
    expect(reduced).toContain(".ui-sheet-backdrop::before");
    expect(reduced).toContain("animation: none !important");
  });

  it("no sheet keyframe animates a layout property (transform and opacity only)", () => {
    const keyframes = [...sheetCss.matchAll(/@keyframes (ui-(?:sheet|scrim)[\w-]*) \{((?:[^{}]|\{[^{}]*\})*)\}/g)];
    expect(keyframes.length).toBeGreaterThanOrEqual(8);
    for (const [, name, body] of keyframes) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.every((p) => p === "transform" || p === "opacity"), `${name}: ${props.join(",")}`).toBe(true);
    }
  });
});

describe("batch 8 motion tokens (visuals plan 4c)", () => {
  it("the CSS spring curves are the linear() samples of the SPRING presets", () => {
    for (const name of ["snappy", "smooth", "gentle"] as const) expect(globals).toContain(`--spring-${name}: ${springLinear(SPRING[name]).easing};`);
  });
  it("enter, reduced fade and press values mirror lib/motion.ts", () => {
    expect(globals).toContain(`--enter-ms: ${ENTER.ms}ms;`);
    expect(globals).toContain(`--enter-rise: ${ENTER.rise}px;`);
    expect(globals).toContain(`--enter-step: ${ENTER.staggerMs}ms;`);
    expect(globals).toContain(`--reduced-fade-ms: ${REDUCED_FADE_MS}ms;`);
  });
  it("reduced motion: enters are an opacity fade only and the press does not scale", () => {
    const block = globals.slice(globals.indexOf("--reduced-fade-ms: 120ms;"));
    expect(block).toMatch(/prefers-reduced-motion: reduce\) \{\s*:root \{ --press-scale: 1; \}\s*\.enter-hero, \.enter-list > :nth-child\(-n \+ 6\) \{ animation: enter-fade/);
  });
  it("the sheet springs in with the gentle curve", () => {
    expect(sheetCss).toContain("animation: ui-sheet-rise var(--motion-slow) var(--spring-gentle) both;");
  });
});
