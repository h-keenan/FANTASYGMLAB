import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DeskColumns, DeskGrid } from "@/components/ui/DeskColumns";

describe("DeskColumns", () => {
  it("renders main before side before foot, so the DOM order is the visual order", () => {
    const { container } = render(<DeskColumns main={<p>main</p>} side={<p>side</p>} foot={<p>foot</p>} />);
    expect(Array.from(container.querySelectorAll("p")).map((el) => el.textContent)).toEqual(["main", "side", "foot"]);
  });

  it("leaves the side wrapper empty when there is no side, so the CSS can collapse it", () => {
    const { container } = render(<DeskColumns main={<p>main</p>} side={null} />);
    expect(container.querySelector(".desk-side")?.childNodes.length).toBe(0);
  });

  it("carries the side size and the solo mode as data attributes", () => {
    render(<DeskColumns main={<p>m</p>} sideSize="half" solo="full" testId="desk" />);
    const desk = screen.getByTestId("desk");
    expect(desk.getAttribute("data-side")).toBe("half");
    expect(desk.getAttribute("data-solo")).toBe("full");
  });

  it("DeskGrid keeps its children in order", () => {
    const { container } = render(
      <DeskGrid>
        <p>one</p>
        <p>two</p>
        <p>three</p>
      </DeskGrid>,
    );
    expect(Array.from(container.querySelectorAll("p")).map((el) => el.textContent)).toEqual(["one", "two", "three"]);
  });
});

describe("desk CSS", () => {
  const css = readFileSync(path.join(__dirname, "..", "..", "app", "globals.css"), "utf8");

  it("the wrappers are display: contents outside the 1440px media query", () => {
    expect(css).toMatch(/\.desk, \.desk-main, \.desk-side, \.desk-foot, \.desk-tiles \{ display: contents; \}/);
    const grid = css.indexOf("display: grid;\n    grid-template-columns: minmax(0, 1fr) var(--desk-side);");
    const query = css.lastIndexOf("@media (min-width: 1440px)", grid);
    expect(query).toBeGreaterThan(css.indexOf(".desk, .desk-main"));
  });

  it("the wide shell only applies from 1440px", () => {
    expect(css).toMatch(/@media \(min-width: 1440px\) \{\s*\.page-shell\.page-shell-desk \{ max-width: var\(--content-max\); \}\s*\}/);
  });

  it("tile strips wrap inside the side column instead of scrolling sideways", () => {
    expect(css).toContain(".desk-side .desk-wrap { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); overflow: visible; }");
  });

  it("an empty side collapses and the sticky rail is capped to the window height", () => {
    expect(css).toContain(".desk > .desk-side:empty, .desk > .desk-main:empty { display: none; }");
    expect(css).toContain(".desk:has(> .desk-side:empty), .desk:has(> .desk-main:empty) {");
    expect(css).toContain("max-height: calc(100dvh - var(--desk-top) - var(--page-gap));");
  });
});
