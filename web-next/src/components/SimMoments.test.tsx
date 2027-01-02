import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SimNoticeBanner, SimNoticeBannerHost, SimPickBanner, SimWeekStamp } from "@/components/SimMoments";
import { SIM_CELEBRATIONS_KEY, simNoticeStore, type SimBannerNotice } from "@/lib/simMoments";

vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: () => <span /> }));
vi.mock("@/components/SimGameParts", () => ({
  SimPlayerChip: ({ player, shortName }: { player: { name: string }; shortName?: boolean }) => <span data-short={shortName ? "1" : "0"}>{player.name}</span>,
  simToneColor: () => "var(--color-warning)",
}));

const pick = { pick_no: 7, round: 1, team_id: "me", player: { id: "1", name: "Jalen Pruitt", pos: "WR", team: "CIN", headshot_id: "1" }, adp: 13, value_over_adp: 6, auto: false } as never;
const recap = {
  your_game: { result: "win", your_pts: 112.4, opp_pts: 98.1, opponent_name: "Ghosts", starters: [{ player: { name: "Jalen Pruitt" }, pts: 31.4, flag: null }] },
  standings: [{ is_you: true, wins: 4, losses: 2, rank: 3, rank_prev: 5 }],
};

describe("Sim moments", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useRealTimers();
  });

  const earlier = { ...(pick as object), pick_no: 3, round: 1, value_over_adp: 6, player: { id: "2", name: "Marcus Hale", pos: "RB", team: "DAL", headshot_id: "2" } } as never;
  const second = { ...(pick as object), pick_no: 18, round: 2, value_over_adp: -4, player: { id: "3", name: "Dak Henry", pos: "RB", team: "BAL", headshot_id: "3" } } as never;
  const third = { ...(pick as object), pick_no: 31, round: 3, value_over_adp: -4, player: { id: "4", name: "Sam Lowe", pos: "TE", team: "NYG", headshot_id: "4" } } as never;

  it("pick banner: shows the pick already revealed, as a status (not a dialog) that takes no scroll lock", () => {
    render(<SimPickBanner queue={[pick]} board={[pick]} onQueue={vi.fn()} />);
    expect(screen.getByText("J. Pruitt")).toBeTruthy();
    expect(screen.getByText("YOUR PICK · RD 1, #7")).toBeTruthy();
    expect(screen.getByTestId("pick-grade").textContent).toBe("A-");
    expect(screen.getByText("+6 over his slot")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your pick, round 1, number 7, J. Pruitt, wide receiver, grade A minus");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.documentElement.style.overflow).not.toBe("hidden");
    expect(screen.queryByText("Tap to reveal your pick")).toBeNull();
  });

  it("tap expands to the board (newest first), Collapse folds it back, Continue clears everything", async () => {
    const onQueue = vi.fn();
    render(<SimPickBanner queue={[second]} board={[earlier, second]} onQueue={onQueue} />);
    expect(screen.queryByText("Your board so far")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Expand your pick/ }));
    expect(screen.getByText("Your board so far")).toBeTruthy();
    expect(screen.getAllByTestId("board-row").map((r) => r.textContent)).toEqual([expect.stringContaining("Dak Henry"), expect.stringContaining("Marcus Hale")]);
    expect(screen.getByText("Marcus Hale").getAttribute("data-short")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    await waitFor(() => expect(screen.queryByText("Your board so far")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Expand your pick/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onQueue).toHaveBeenCalledWith([]);
  });

  it("X clears only the visible pick; the +N more chip shows only when 2 or more are waiting", () => {
    const onQueue = vi.fn();
    const { rerender } = render(<SimPickBanner queue={[second, earlier]} board={[]} onQueue={onQueue} />);
    expect(screen.queryByTestId("pick-banner-more")).toBeNull();
    rerender(<SimPickBanner queue={[third, second, earlier]} board={[]} onQueue={onQueue} />);
    expect(screen.getByTestId("pick-banner-more").textContent).toBe("+2 more");
    expect(screen.getByText("S. Lowe")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss your pick" }));
    expect(onQueue).toHaveBeenCalledWith([second, earlier]);
  });

  it("a newer pick replaces the visible one in place", () => {
    const { rerender } = render(<SimPickBanner queue={[pick]} board={[]} onQueue={vi.fn()} />);
    rerender(<SimPickBanner queue={[second, pick]} board={[]} onQueue={vi.fn()} />);
    expect(screen.getByText("D. Henry")).toBeTruthy();
    expect(screen.queryByText("J. Pruitt")).toBeNull();
    expect(screen.getByText("4 under his slot")).toBeTruthy();
  });

  it("auto-dismisses 6s after arrival, a new pick restarts it, and expanding pauses it", () => {
    vi.useFakeTimers();
    const onQueue = vi.fn();
    const { rerender } = render(<SimPickBanner queue={[pick]} board={[]} onQueue={onQueue} />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(onQueue).not.toHaveBeenCalled();
    rerender(<SimPickBanner queue={[second, pick]} board={[]} onQueue={onQueue} />);
    act(() => void vi.advanceTimersByTime(2999));
    expect(onQueue).not.toHaveBeenCalled();
    // 5s + 3s: the 8s ceiling lands before the restarted 6s would.
    act(() => void vi.advanceTimersByTime(1));
    expect(onQueue).toHaveBeenCalledWith([]);
  });

  it("expanded and touched banners do not auto-dismiss", () => {
    vi.useFakeTimers();
    const onQueue = vi.fn();
    render(<SimPickBanner queue={[pick]} board={[pick]} onQueue={onQueue} />);
    fireEvent.click(screen.getByRole("button", { name: /Expand your pick/ }));
    act(() => void vi.advanceTimersByTime(20000));
    expect(onQueue).not.toHaveBeenCalled();
  });

  it("Escape and a swipe up clear all", () => {
    const onQueue = vi.fn();
    render(<SimPickBanner queue={[second, pick]} board={[]} onQueue={onQueue} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onQueue).toHaveBeenCalledWith([]);
    onQueue.mockClear();
    const card = screen.getByTestId("pick-banner");
    fireEvent.pointerDown(card, { clientY: 100 });
    fireEvent.pointerUp(card, { clientY: 40 });
    expect(onQueue).toHaveBeenCalledWith([]);
  });

  it("week stamp rolls in, then stamps with the record and a J. Surname note", async () => {
    vi.useFakeTimers();
    render(<SimWeekStamp recap={recap} />);
    expect(screen.getByTestId("week-rolling").textContent).toBe("Scores rolling in...");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("week-stamp").textContent).toContain("4-2, up to 3rd");
    expect(screen.getByTestId("week-stamp").textContent).toContain("J. Pruitt led you with 31.4");
  });

  it("with Celebrations off nothing renders", () => {
    window.localStorage.setItem(SIM_CELEBRATIONS_KEY, "off");
    const { container } = render(<SimWeekStamp recap={recap} />);
    expect(container.textContent).toBe("");
  });
});

describe("Notice banner (every Sim action notice, pinned)", () => {
  const note = (id: string, title: string, extra: Partial<SimBannerNotice> = {}): SimBannerNotice => ({ id, tone: "warning", title, ...extra });

  beforeEach(() => {
    simNoticeStore.clear();
    vi.useRealTimers();
  });

  it("shows the title and line as a polite status, fixed to the viewport, with no dialog, scroll lock or focus move", () => {
    const before = document.activeElement;
    render(<SimNoticeBanner queue={[note("a", "Your roster is full", { line: "Cut or move one player first." })]} onQueue={vi.fn()} />);
    const card = screen.getByTestId("notice-banner");
    expect(card.parentElement?.className).toContain("fixed");
    expect(screen.getByText("Your roster is full")).toBeTruthy();
    expect(screen.getByText("Cut or move one player first.")).toBeTruthy();
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.documentElement.style.overflow).not.toBe("hidden");
    expect(document.activeElement).toBe(before);
  });

  it("X clears the visible notice; older ones then surface; the +N more chip follows the pick rule", () => {
    const onQueue = vi.fn();
    const q = [note("c", "Third"), note("b", "Second"), note("a", "First")];
    render(<SimNoticeBanner queue={q} onQueue={onQueue} />);
    expect(screen.getByTestId("notice-banner-more").textContent).toBe("+2 more");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(onQueue).toHaveBeenCalledWith([q[1], q[2]]);
  });

  it("two notices show no chip", () => {
    render(<SimNoticeBanner queue={[note("b", "Second"), note("a", "First")]} onQueue={vi.fn()} />);
    expect(screen.queryByTestId("notice-banner-more")).toBeNull();
  });

  it("dismisses itself 6s after it went up, never later than 8s, and Escape or a swipe up clears all", async () => {
    vi.useFakeTimers();
    const onQueue = vi.fn();
    render(<SimNoticeBanner queue={[note("a", "Trade completed")]} onQueue={onQueue} />);
    await act(async () => {
      vi.advanceTimersByTime(5900);
    });
    expect(onQueue).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(onQueue).toHaveBeenCalledWith([]);
    onQueue.mockClear();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onQueue).toHaveBeenCalledWith([]);
    onQueue.mockClear();
    const card = screen.getByTestId("notice-banner");
    fireEvent.pointerDown(card, { clientY: 100 });
    fireEvent.pointerUp(card, { clientY: 40 });
    expect(onQueue).toHaveBeenCalledWith([]);
  });

  it("a touch pauses the clock", async () => {
    vi.useFakeTimers();
    const onQueue = vi.fn();
    render(<SimNoticeBanner queue={[note("a", "Trade completed")]} onQueue={onQueue} />);
    fireEvent.pointerDown(screen.getByTestId("notice-banner"), { clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(20000);
    });
    expect(onQueue).not.toHaveBeenCalled();
  });

  it("an action button runs and dismisses; a player notice opens his quick view on tap", () => {
    const run = vi.fn();
    const onOpen = vi.fn();
    const onQueue = vi.fn();
    const { rerender } = render(<SimNoticeBanner queue={[note("a", "Roster full", { action: { label: "Make room", run } })]} onQueue={onQueue} />);
    fireEvent.click(screen.getByRole("button", { name: "Make room" }));
    expect(run).toHaveBeenCalled();
    expect(onQueue).toHaveBeenCalledWith([]);
    onQueue.mockClear();
    rerender(<SimNoticeBanner queue={[note("w", "Claim won: J. Chase", { tone: "success", line: "Added to your roster", player: { id: "1", name: "Ja'Marr Chase", pos: "WR", team: "CIN", headshot_id: "1" }, onOpen })]} onQueue={onQueue} />);
    fireEvent.click(screen.getByRole("button", { name: /Open Ja'Marr Chase/ }));
    expect(onOpen).toHaveBeenCalled();
    expect(onQueue).toHaveBeenCalledWith([]);
  });

  it("the host draws the shared store (so a ctx.notify reaches it) and empties it when it unmounts", () => {
    const { unmount } = render(<SimNoticeBannerHost />);
    expect(screen.queryByTestId("notice-banner")).toBeNull();
    act(() => {
      simNoticeStore.push({ tone: "danger", title: "Over the limit by 2: cut or trade to add players." });
    });
    expect(screen.getByText("Over the limit by 2: cut or trade to add players.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByTestId("notice-banner")).toBeNull();
    act(() => {
      simNoticeStore.push({ tone: "warning", title: "left behind" });
    });
    unmount();
    expect(simNoticeStore.get()).toEqual([]);
  });

  it("sits below the pick banner when both are up", () => {
    render(
      <>
        <SimPickBanner queue={[pick]} board={[pick]} onQueue={vi.fn()} />
        <SimNoticeBannerHost />
      </>,
    );
    act(() => {
      simNoticeStore.push({ tone: "warning", title: "Roster is full" });
    });
    expect((screen.getByTestId("notice-banner").parentElement as HTMLElement).style.top).toContain("96px");
  });
});
