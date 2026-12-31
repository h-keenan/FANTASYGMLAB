import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { Chip, ListRow, Surface } from "./kit";
import * as kit from "./kit";

const css = readFileSync(join(__dirname, "ui.css"), "utf8");

describe("Surface", () => {
  it("renders the glass surface at the default variant and padding", () => {
    render(<Surface>Body</Surface>);
    const el = screen.getByTestId("surface");
    expect(el.className).toContain("glass-surface");
    expect(el.className).not.toContain("glass-surface--primary");
    expect(el.style.padding).toBe("12px");
  });

  it("primary adds the accent glow and padding maps to the scale", () => {
    render(
      <Surface variant="primary" padding="lg">
        Body
      </Surface>,
    );
    const el = screen.getByTestId("surface");
    expect(el.className).toContain("glass-surface--primary");
    expect(el.style.padding).toBe("16px");
  });

  it("onPress makes it one 44px button", () => {
    const onPress = vi.fn();
    render(
      <Surface onPress={onPress} ariaLabel="Open offers">
        Body
      </Surface>,
    );
    const button = screen.getByRole("button", { name: "Open offers" });
    expect(button.style.minHeight).toBe("var(--touch-target-min)");
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("ListRow", () => {
  it("keeps a short value on one line and lets a long one wrap", () => {
    const { container, rerender } = render(<ListRow title="Team" value="4-1" />);
    expect(container.querySelector(".kit-row-value")).toHaveAttribute("data-short");
    rerender(<ListRow title="Team" value="Two first round picks" />);
    expect(container.querySelector(".kit-row-value")).not.toHaveAttribute("data-short");
  });

  it("shows title, subtitle, value and its label", () => {
    render(<ListRow title="J. Chase" subtitle="WR, CIN" value="91" valueLabel="OVR" />);
    expect(screen.getByText("J. Chase")).toBeInTheDocument();
    expect(screen.getByText("WR, CIN")).toBeInTheDocument();
    expect(screen.getByText("91")).toHaveAttribute("data-tone", "default");
    expect(screen.getByText("OVR")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("money tone is the green value and a trailing node replaces the value", () => {
    const { rerender } = render(<ListRow title="B. Robinson" value="$9" valueLabel="bid" valueTone="money" />);
    expect(screen.getByText("$9")).toHaveAttribute("data-tone", "money");
    rerender(<ListRow title="T. Hill" value="ignored" trailing={<span>Out</span>} />);
    expect(screen.getByText("Out")).toBeInTheDocument();
    expect(screen.queryByText("ignored")).toBeNull();
  });

  it("a tappable row is a button with a chevron, and the chevron can be turned off", () => {
    const onPress = vi.fn();
    const { rerender } = render(<ListRow title="J. Chase" onPress={onPress} ariaLabel="J. Chase, WR" />);
    fireEvent.click(screen.getByRole("button", { name: "J. Chase, WR" }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-icon='chevron-right']")).not.toBeNull();
    rerender(<ListRow title="J. Chase" onPress={onPress} chevron={false} />);
    expect(document.querySelector("[data-icon='chevron-right']")).toBeNull();
  });

  it("a link row renders an anchor and divider false is recorded", () => {
    render(<ListRow title="Settings" href="/settings" divider={false} />);
    const link = screen.getByRole("link", { name: /Settings/ });
    expect(link).toHaveAttribute("href", "/settings");
    expect(link).toHaveAttribute("data-divider", "false");
  });

  it("a row is at least 44px tall and the avatar slot is decorative", () => {
    render(<ListRow title="Row" avatar={<b>JC</b>} />);
    expect(css).toMatch(/\.kit-row \{[^}]*min-height: var\(--touch-target-min\)/);
    expect(screen.getByText("JC").parentElement).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Chip", () => {
  it("is a toggle button that reflects selected and fires onPress", () => {
    const onPress = vi.fn();
    const { rerender } = render(<Chip onPress={onPress}>RB</Chip>);
    const chip = screen.getByRole("button", { name: "RB" });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
    rerender(<Chip selected>RB</Chip>);
    expect(screen.getByRole("button", { name: "RB" })).toHaveAttribute("aria-pressed", "true");
  });

  it("disabled is inert", () => {
    const onPress = vi.fn();
    render(
      <Chip disabled onPress={onPress}>
        TE
      </Chip>,
    );
    fireEvent.click(screen.getByRole("button", { name: "TE" }));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "TE" })).toBeDisabled();
  });

  it("has a 44px target, a focus ring and drops motion under reduced motion", () => {
    expect(css).toMatch(/\.kit-chip \{[^}]*min-height: var\(--touch-target-min\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.kit-chip,/);
    const globals = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");
    expect(globals).toMatch(/:focus-visible \{[^}]*outline: 2px solid transparent;[^}]*box-shadow: var\(--focus-ring\)/);
    expect(globals).toMatch(/@media \(forced-colors: active\) \{\s*:focus-visible \{\s*outline: 2px solid Highlight/);
  });
});

describe("kit exports", () => {
  it("exposes the preferred tab control from one place", () => {
    expect(typeof kit.SegmentedControl).toBe("function");
    expect(typeof kit.Tabs).toBe("function");
    expect(typeof kit.Button).toBe("function");
  });
});
