import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Menu } from "@/components/ui/Menu";

describe("Menu focus (WAI-ARIA menu button)", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const open = () => fireEvent.click(screen.getByRole("button", { name: "Actions" }));

  it("returns focus to the trigger after choosing an action", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "Rename", onSelect: () => {} }]} />);
    open();
    const item = screen.getByRole("menuitem", { name: "Rename" });
    item.focus();
    fireEvent.click(item);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Actions" }));
  });

  it("leaves focus alone when the action opened something that took it", () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "Open dialog", onSelect: () => outside.focus() }]} />);
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open dialog" }));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("does not steal focus for a link item that navigates", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "l", label: "Go", href: "/somewhere" }]} />);
    open();
    const link = screen.getByRole("menuitem", { name: "Go" });
    link.focus();
    fireEvent.click(link);
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Actions" }));
  });

  it("closes on Tab and leaves focus on the trigger so Tab moves on from there", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "A", onSelect: () => {} }]} />);
    open();
    const item = screen.getByRole("menuitem", { name: "A" });
    item.focus();
    act(() => {
      fireEvent.keyDown(item, { key: "Tab" });
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Actions" }));
  });

  it("Tab on a closed menu does nothing", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "A" }]} />);
    const trigger = screen.getByRole("button", { name: "Actions" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("Menu placement", () => {
  it("renders the list in a portal on body, outside any ancestor stacking context", () => {
    const { container } = render(
      <div className="glass-surface" style={{ backdropFilter: "blur(4px)" }}>
        <Menu label="Actions" trigger="..." items={[{ key: "a", label: "Rename", onSelect: () => {} }]} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    const list = screen.getByRole("menu");
    expect(container.contains(list)).toBe(false);
    expect(list.parentElement).toBe(document.body);
    expect(list.style.position).toBe("fixed");
  });

  it("flips above the trigger near the bottom of the screen and follows a resize", () => {
    Object.defineProperty(window, "innerHeight", { value: 600, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: 400, configurable: true });
    let triggerTop = 560;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("aria-haspopup")) return { top: triggerTop, bottom: triggerTop + 40, left: 300, right: 340, width: 40, height: 40, x: 300, y: triggerTop, toJSON: () => ({}) } as DOMRect;
      return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(192);
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "Rename" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    const list = screen.getByRole("menu");
    expect(parseFloat(list.style.top)).toBe(560 - 4 - 100);
    triggerTop = 100;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(parseFloat(list.style.top)).toBe(144);
    vi.restoreAllMocks();
  });

  it("outside click still closes, a click inside the portaled list does not", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "Rename" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Rename" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
