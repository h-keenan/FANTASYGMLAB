import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LiveAnnouncer } from "@/components/LiveAnnouncer";
import { resetAnnouncerForTests } from "@/lib/announcer";
import { GroupedList, orderGroupedItems } from "@/components/ui/GroupedList";
import { Menu } from "@/components/ui/Menu";
import { Toast } from "@/components/ui/Toast";
import { Tooltip } from "@/components/ui/Tooltip";

describe("GroupedList", () => {
  it("puts destructive rows last and shows value, chevron and control", () => {
    const items = [
      { key: "del", label: "Delete account", destructive: true, onPress: () => {} },
      { key: "theme", label: "Theme", value: "Night", onPress: () => {} },
      { key: "haptics", label: "Haptics", control: <button role="switch" aria-checked="true" aria-label="Haptics" /> },
    ];
    expect(orderGroupedItems(items).map((i) => i.key)).toEqual(["theme", "haptics", "del"]);
    render(<GroupedList title="Settings" items={items} />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    const rows = document.querySelectorAll(".grouped-row");
    expect(rows[rows.length - 1].getAttribute("data-destructive")).toBe("true");
    expect(screen.getByText("Night")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Haptics" })).toBeInTheDocument();
    expect(rows[0].querySelector(".grouped-row-chevron")).not.toBeNull();
    expect(rows[rows.length - 1].querySelector(".grouped-row-chevron")).toBeNull();
  });
});

describe("Menu", () => {
  it("opens, lists the destructive item last, selects and closes", () => {
    const onSelect = vi.fn();
    render(<Menu label="More actions" trigger="..." items={[{ key: "d", label: "Delete", destructive: true }, { key: "r", label: "Rename", onSelect }]} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Rename", "Delete"]);
    fireEvent.click(items[0]);
    expect(onSelect).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("closes on Escape", () => {
    render(<Menu label="Actions" trigger="..." items={[{ key: "a", label: "A" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("Tooltip", () => {
  it("shows on focus and hides on blur", () => {
    render(
      <Tooltip text="Explains the thing">
        <button>Go</button>
      </Tooltip>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Go" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Explains the thing");
    fireEvent.blur(screen.getByRole("button", { name: "Go" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

describe("Toast", () => {
  it("is spoken through the shared announcer: errors assertively, others politely", () => {
    vi.useFakeTimers();
    try {
      resetAnnouncerForTests();
      render(<LiveAnnouncer />);
      render(<Toast message="Saved" tone="success" />);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Saved");
      render(<Toast message="Could not save" tone="error" />);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("Could not save");
    } finally {
      vi.useRealTimers();
    }
  });
});
