import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DismissibleModule, TodayRestoreLine } from "@/components/DismissibleModule";
import { dismissedCount, resetDismissedForTests } from "@/lib/todayDismiss";

function setReducedMotion(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: on && query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {} }),
  });
}

function Stack() {
  return (
    <>
      <DismissibleModule leagueId="L1" id="hero" label="Do this first">
        <a href="/x">Hero card</a>
      </DismissibleModule>
      <DismissibleModule leagueId="L1" id="matchup" label="this week's matchup">
        <p>Matchup card</p>
      </DismissibleModule>
      <TodayRestoreLine leagueId="L1" />
    </>
  );
}

describe("DismissibleModule", () => {
  beforeEach(() => {
    setReducedMotion(true);
    resetDismissedForTests();
  });
  afterEach(() => {
    // @ts-expect-error test cleanup
    delete window.matchMedia;
    resetDismissedForTests();
  });

  it("the Dismiss button removes the module (instantly under reduced motion) and the quiet line restores it", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<Stack />);
    expect(screen.queryByTestId("today-restore-dismissed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss Do this first" }));
    expect(screen.queryByText("Hero card")).toBeNull();
    expect(screen.getByText("Matchup card")).toBeInTheDocument();
    expect(screen.getByTestId("today-restore-dismissed")).toHaveTextContent("Show 1 dismissed");
    fireEvent.click(screen.getByTestId("today-restore-dismissed"));
    expect(screen.getByText("Hero card")).toBeInTheDocument();
    expect(screen.queryByTestId("today-restore-dismissed")).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("a mostly vertical drag does not dismiss", () => {
    render(<Stack />);
    const card = document.querySelector('[data-dismissible="hero"]') as HTMLElement;
    fireEvent.pointerDown(card, { pointerId: 1, isPrimary: true, pointerType: "touch", clientX: 200, clientY: 100 });
    fireEvent.pointerMove(card, { pointerId: 1, isPrimary: true, pointerType: "touch", clientX: 150, clientY: 180 });
    fireEvent.pointerUp(card, { pointerId: 1, isPrimary: true, pointerType: "touch", clientX: 150, clientY: 180 });
    expect(dismissedCount("L1")).toBe(0);
  });
});
