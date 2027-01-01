import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RookieAdpBoard } from "@/components/RookieAdpBoard";

describe("RookieAdpBoard before the new class is in", () => {
  it("says so in plain words and points to College Prospects", () => {
    const open = vi.fn();
    render(<RookieAdpBoard board={{ rows: [], source: null, class_pending: true, class_year: 2027 }} onOpenProspects={open} />);
    expect(screen.getByTestId("rookie-board-pending").textContent).toContain("The 2027 rookie class is not in yet");
    fireEvent.click(screen.getByRole("button", { name: /College Prospects/ }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("still shows nothing when there is simply no board", () => {
    const { container } = render(<RookieAdpBoard board={{ rows: [], source: null }} />);
    expect(container.textContent).toBe("");
  });
});
