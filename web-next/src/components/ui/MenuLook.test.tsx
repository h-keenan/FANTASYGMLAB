import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Menu } from "@/components/ui/Menu";

const open = () => fireEvent.click(screen.getByRole("button", { name: "Actions" }));

describe("Menu look", () => {
  it("draws an optional 20px icon before the label, and nothing when an item has none", () => {
    render(
      <Menu
        label="Actions"
        trigger="..."
        items={[
          { key: "a", label: "Find a trade", icon: "swap" },
          { key: "b", label: "Plain" },
        ]}
      />,
    );
    open();
    const withIcon = screen.getByRole("menuitem", { name: "Find a trade" });
    const svg = withIcon.querySelector("svg[data-icon='swap']");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("width", "20");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("menuitem", { name: "Plain" }).querySelector("svg")).toBeNull();
  });

  it("puts the destructive item last with exactly one divider above it", () => {
    render(
      <Menu
        label="Actions"
        trigger="..."
        items={[
          { key: "d", label: "Drop player", destructive: true, icon: "close" },
          { key: "a", label: "Find a trade", icon: "swap" },
          { key: "b", label: "Add to watchlist", icon: "eye" },
        ]}
      />,
    );
    open();
    const menu = screen.getByRole("menu");
    const names = within(menu).getAllByRole("menuitem").map((el) => el.textContent);
    expect(names).toEqual(["Find a trade", "Add to watchlist", "Drop player"]);
    const separators = within(menu).getAllByRole("separator");
    expect(separators).toHaveLength(1);
    expect(separators[0].nextElementSibling).toBe(screen.getByRole("menuitem", { name: "Drop player" }));
  });

  it("two destructive items still get one divider, and a menu with only calm items gets none", () => {
    const { unmount } = render(
      <Menu label="Actions" trigger="..." items={[{ key: "a", label: "Report" }, { key: "b", label: "Block", destructive: true }, { key: "c", label: "Delete", destructive: true }]} />,
    );
    open();
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    unmount();
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "One" }, { key: "b", label: "Two" }]} />);
    open();
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("a menu that is only a destructive item has no divider above it", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "d", label: "Delete game", destructive: true }]} />);
    open();
    expect(screen.queryByRole("separator")).toBeNull();
  });
});
