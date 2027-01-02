import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button, ButtonLink } from "@/components/Button";

const CSS = readFileSync(join(__dirname, "../app/globals.css"), "utf8");

function channel(v: number) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
function ratio(a: string, b: string) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("capsule Button", () => {
  it("every variant is the same capsule family, with the compact size at 44", () => {
    const variants = ["primary", "secondary", "ghost", "danger"] as const;
    render(
      <>
        {variants.map((v) => (
          <Button key={v} variant={v}>{`Go ${v}`}</Button>
        ))}
        <ButtonLink href="/x" variant="primary" size="sm">Link</ButtonLink>
      </>,
    );
    for (const v of variants) expect(screen.getByRole("button", { name: `Go ${v}` }).className).toContain(`btn-${v}`);
    expect(screen.getByRole("link", { name: "Link" }).className).toContain("btn-sm");
    expect(CSS).toMatch(/--radius-button: 999px/);
    expect(CSS).toMatch(/--button-height: 52px/);
    expect(CSS).toMatch(/--button-height-compact: 44px/);
  });

  it("the main button is a gradient in both themes and its ink is at least 4.5:1 on both gradient ends", () => {
    expect(CSS).toMatch(/\.btn-primary \{\s*background: linear-gradient\(180deg, var\(--btn-main-from\), var\(--btn-main-to\)\)/);
    const get = (name: string) => [...CSS.matchAll(new RegExp(`--${name}: (#[0-9a-fA-F]{6});`, "g"))].map((m) => m[1]);
    const from = get("btn-main-from");
    const to = get("btn-main-to");
    const ink = get("btn-primary-ink");
    expect(from).toHaveLength(3); // dark, light media query, light manual override
    const [dFrom, lFrom] = from;
    const [dTo, lTo] = to;
    const [dInk, lInk] = ink;
    for (const [bg, fg] of [[dFrom, dInk], [dTo, dInk], [lFrom, lInk], [lTo, lInk]] as const) expect(ratio(bg, fg)).toBeGreaterThanOrEqual(4.5);
  });

  it("disabled buttons are disabled", () => {
    render(<Button variant="primary" disabled>Off</Button>);
    expect(screen.getByRole("button", { name: "Off" })).toBeDisabled();
  });

  it("working: busy, disabled, label kept, and no second submit", () => {
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Saving</Button>);
    const el = screen.getByRole("button", { name: "Saving" });
    expect(el).toHaveAttribute("aria-busy", "true");
    expect(el).toBeDisabled();
    expect(el.querySelector(".btn-spinner")).not.toBeNull();
    fireEvent.click(el);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows the disabledReason under a disabled button", () => {
    render(<Button disabled disabledReason="Pick one to continue">Go</Button>);
    expect(screen.getByText("Pick one to continue")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go" })).toHaveAccessibleDescription("Pick one to continue");
  });

  it("presses scale only when motion is allowed", () => {
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.btn-plain \{ transition: none; \}\s*\.btn-plain:active[^}]*transform: none/);
  });
});

describe("a working button keeps its colour", () => {
  it("the muted rules leave aria-busy buttons alone, so a main button never flashes grey while it works", () => {
    for (const rule of CSS.match(/^\.btn-[a-z]+:disabled[^{]*\{[^}]*(background|color:)[^}]*\}/gm) ?? []) {
      expect(rule).toContain(':disabled:not([aria-busy="true"])');
    }
    expect(CSS).toContain('.btn-ghost:disabled:not([aria-busy="true"]), .btn-ghost[aria-disabled="true"] { background: transparent;');
  });

  it("disabled is one flat grey look: never a white pill, never the outline of a live button", () => {
    const rule = CSS.split("\n").find((line) => line.startsWith('.btn-plain:disabled:not([aria-busy="true"])')) ?? "";
    expect(rule).toContain("background: var(--btn-disabled-fill)");
    expect(rule).toContain("color: var(--color-text-muted)");
    expect(CSS).toContain('.btn-secondary[aria-disabled="true"] { border-color: var(--btn-disabled-edge);');
    expect(CSS).not.toMatch(/btn-(primary|danger|secondary):disabled[^{]*\{ background/);
  });

  it("loadingLabel: its room is kept from the start, and the name a screen reader hears does not change", () => {
    const { rerender } = render(<Button loadingLabel="Checking Sleeper…">Show me my team</Button>);
    const el = screen.getByRole("button", { name: "Show me my team" });
    expect(el).toHaveClass("btn-stack");
    expect(el.querySelector(".btn-working")).toHaveTextContent("Checking Sleeper…");
    rerender(<Button loading loadingLabel="Checking Sleeper…">Show me my team</Button>);
    expect(screen.getByRole("button", { name: "Show me my team" })).toHaveAttribute("aria-busy", "true");
    expect(el.querySelectorAll(".btn-spinner")).toHaveLength(1);
  });
  it("flush drops the side padding but not the height", () => {
    render(<Button variant="ghost" size="sm" flush>See all</Button>);
    expect(screen.getByRole("button", { name: "See all" }).className).toContain("btn-flush");
    expect(CSS).toMatch(/\.btn-flush \{ padding-inline: 0; min-width: var\(--touch-target-min\)/);
  });
});
