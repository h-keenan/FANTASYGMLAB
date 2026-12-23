import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { SimNotice } from "../SimGameParts";
import { CompactModule } from "./CompactModule";

describe("CompactModule", () => {
  it("collapsed it shows the dense summary and a usable action, not an empty header", () => {
    const onDraft = vi.fn();
    render(
      <CompactModule
        id="test.clock"
        title="Draft clock"
        persist={false}
        parts={[{ key: "rp", text: "R1 P2", strong: true }, { key: "s", text: "You pick now" }, { key: "n", text: "need RB/WR" }]}
        action={<button onClick={onDraft}>Draft Gibbs</button>}
      >
        <p>expanded body</p>
      </CompactModule>,
    );
    expect(screen.getByTestId("compact-summary")).toHaveTextContent("R1 P2 · You pick now · need RB/WR");
    expect(screen.queryByText("expanded body")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Draft Gibbs" }));
    expect(onDraft).toHaveBeenCalledTimes(1);
    // The action does not toggle the module.
    expect(screen.queryByText("expanded body")).toBeNull();
  });

  it("expands on tap and collapses again (the body plays its exit, then leaves)", async () => {
    render(
      <CompactModule id="test.toggle" title="Board" persist={false} parts={[{ key: "a", text: "1/192 picks" }]}>
        <p>expanded body</p>
      </CompactModule>,
    );
    const header = screen.getByRole("button", { name: /Board: 1\/192 picks\. Expand/ });
    expect(header).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(header);
    expect(screen.getByText("expanded body")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collapse/ })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: /Collapse/ }));
    await waitFor(() => expect(screen.queryByText("expanded body")).toBeNull());
  });
});

describe("CompactModule row anatomy", () => {
  it("is icon tile + title + ONE truncated summary line + ONE value chip + chevron, with the chip in the accessible name", () => {
    render(
      <CompactModule id="matchup.insights" title="Matchup insights" icon="insights" tone="warning" value="TE -13.7" valueTone="warning" persist={false} parts={[{ key: "v", text: "Opponent favored" }, { key: "g", text: "TE is your gap" }]}>
        <p>body</p>
      </CompactModule>,
    );
    const header = screen.getByRole("button", { name: /Matchup insights: Opponent favored · TE is your gap · TE -13.7\. Expand/ });
    expect(header.querySelectorAll('[data-testid="expand-tile"]')).toHaveLength(1);
    expect(header.querySelector('[data-testid="expand-tile"] use')?.getAttribute("href")).toContain("#scale-outline");
    expect(header.querySelectorAll('[data-testid="expand-value"]')).toHaveLength(1);
    expect(header.querySelector('[data-testid="expand-value"]')).toHaveTextContent("TE -13.7");
    expect(header.querySelector('[data-testid="compact-summary"]')?.className).toContain("truncate");
    expect(header.querySelectorAll('[data-testid="compact-chevron"]')).toHaveLength(1);
    // Regular weight title, never a tiny caps label.
    expect(screen.getByText("Matchup insights").className).not.toContain("uppercase");
  });

  it("every module has the same min-height, picks an icon from its id when none is passed, and expands into a tinted panel", () => {
    render(
      <>
        <CompactModule id="team.roster.bench" title="Bench" persist={false} parts={[{ key: "a", text: "Value 6,120 · Gibbs" }]}><p>bench body</p></CompactModule>
        <CompactModule id="x.plain" title="Plain" persist={false} parts={[{ key: "a", text: "Nothing special here" }]}><p>plain body</p></CompactModule>
      </>,
    );
    const heights = screen.getAllByRole("button").map((b) => (b as HTMLElement).style.minHeight);
    expect(new Set(heights)).toEqual(new Set(["58px"]));
    expect(screen.getByRole("button", { name: /Bench/ }).querySelector("use")?.getAttribute("href")).toContain("#albums-outline");
    fireEvent.click(screen.getByRole("button", { name: /Bench/ }));
    expect(screen.getByTestId("expand-panel")).toContainElement(screen.getByText("bench body"));
  });
});

describe("SimNotice toast", () => {
  it("a confirmation the player caused removes itself after a few seconds", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<SimNotice message="Trade completed." tone="success" onDismiss={onDismiss} />);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it("an error stays until dismissed", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<SimNotice message="Could not trade." tone="danger" onDismiss={onDismiss} />);
    vi.advanceTimersByTime(60000);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
  it("Trade completed: it enters, auto-dismisses after ~4s, then plays its exit and unmounts (never pops)", () => {
    vi.useFakeTimers();
    function Host() {
      const [notice, setNotice] = useState<{ message: string; tone: "success" } | null>(null);
      return (
        <>
          <button type="button" onClick={() => setNotice({ message: "Trade completed.", tone: "success" })}>trigger</button>
          <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={() => setNotice(null)} />
        </>
      );
    }
    render(<Host />);
    expect(screen.queryByTestId("sim-notice")).toBeNull();
    fireEvent.click(screen.getByText("trigger"));
    expect(screen.getByTestId("sim-notice")).toHaveAttribute("data-presence", "entering");
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("sim-notice")).toHaveAttribute("data-presence", "entered");
    act(() => vi.advanceTimersByTime(4000));
    // Timed out: still on screen, but leaving, with its text intact.
    expect(screen.getByTestId("sim-notice")).toHaveAttribute("data-presence", "exiting");
    expect(screen.getByText("Trade completed.")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByTestId("sim-notice")).toBeNull();
    vi.useRealTimers();
  });
});

describe("CompactModule skeleton -> content", () => {
  it("fades the loaded card in only after it was behind its skeleton", () => {
    const { rerender } = render(<CompactModule id="t.load" title="Loading one" persist={false} loading><p>body</p></CompactModule>);
    expect(document.querySelector(".content-reveal")).toBeNull();
    rerender(<CompactModule id="t.load" title="Loading one" persist={false} loading={false}><p>body</p></CompactModule>);
    expect(document.querySelector(".content-reveal")).not.toBeNull();
  });
  it("does not animate content that was never behind a skeleton", () => {
    render(<CompactModule id="t.direct" title="Direct" persist={false}><p>body</p></CompactModule>);
    expect(document.querySelector(".content-reveal")).toBeNull();
  });
});
