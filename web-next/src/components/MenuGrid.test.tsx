import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MenuGrid, currentMenuPath, type MenuGridItem } from "./MenuGrid";

let path = "/sim-leagues/F1/lineup";
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), usePathname: () => path }));

const item = (key: string, href: string): MenuGridItem => ({ key, label: key, name: key, href, glyph: "home", color: "red", pro: false }) as MenuGridItem;
const ITEMS = [item("Home", "/sim-leagues/F1"), item("Team", "/sim-leagues/F1/lineup"), item("Chat", "/sim-leagues/F1/chat")];

describe("MenuGrid", () => {
  beforeEach(() => { path = "/sim-leagues/F1/lineup"; });
  it("lights up one tile, the page you are on", () => {
    render(<MenuGrid items={ITEMS} onClose={() => {}} label="In Sunday Crew" />);
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual(["Team"]);
  });
  it("lets Home open from a page inside the league", () => {
    render(<MenuGrid items={ITEMS} onClose={() => {}} label="In Sunday Crew" />);
    const stop = vi.spyOn(Event.prototype, "preventDefault");
    fireEvent.click(screen.getByRole("link", { name: "Team" }));
    expect(stop).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
    stop.mockRestore();
  });
  it("keeps the parent lit on a deeper page with no tile of its own, and skips links to a spot on a page", () => {
    expect(currentMenuPath(["/sim-leagues/F1", "/sim-leagues/F1/lineup"], "/sim-leagues/F1/draft")).toBe("/sim-leagues/F1");
    expect(currentMenuPath(["/premium#plans"], "/premium")).toBeNull();
  });
});
