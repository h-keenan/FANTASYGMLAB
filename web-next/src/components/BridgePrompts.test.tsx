import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const track = vi.hoisted(() => ({
  viewed: vi.fn(),
  tapped: vi.fn(),
  offered: vi.fn(),
  accepted: vi.fn(),
  dismissed: vi.fn(),
}));
vi.mock("@/lib/beginnerAnalytics", () => ({
  trackBridgeCardViewed: track.viewed,
  trackBridgeCardTapped: track.tapped,
  trackSwitchOffered: track.offered,
  trackSwitchAccepted: track.accepted,
  trackSwitchDismissed: track.dismissed,
}));
let level: string | null = "beginner";
const setLevel = vi.fn();
vi.mock("@/context/ExperienceLevelContext", () => ({ useExperienceLevel: () => ({ level, setLevel }) }));

import { BridgeCard } from "./BridgeCard";
import { SwitchToFullToolsPrompt } from "./SwitchToFullToolsPrompt";
import { SWITCH_DISMISSED_KEY, SWITCH_OFFER_KEY } from "@/lib/beginnerBridge";
import { noteRealLeagueConnected } from "@/lib/bridgeOfferWeb";
import { applySessionUser, userGet } from "@/lib/userStorage";

describe("BridgeCard", () => {
  beforeEach(() => {
    Object.values(track).forEach((m) => m.mockClear());
    window.localStorage.clear();
    applySessionUser("u1");
  });

  it("links to the existing first-league guide after week 3 and reports view and tap", () => {
    level = "new_to_fantasy";
    render(<BridgeCard game={{ phase: "regular_season", week: 4 }} />);
    expect(track.viewed).toHaveBeenCalledWith("week3");
    expect(screen.getByText("Ready for a real league?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ready for a real league?"));
    const cta = screen.getByTestId("bridge-card-cta");
    expect(cta).toHaveAttribute("href", "/start-your-first-league");
    fireEvent.click(cta);
    expect(track.tapped).toHaveBeenCalledWith("week3");
  });

  it("says the season is done at the end", () => {
    level = "beginner";
    render(<BridgeCard game={{ phase: "complete", week: 1 }} />);
    expect(track.viewed).toHaveBeenCalledWith("season_done");
  });

  it.each([
    ["beginner", { phase: "regular_season", week: 3 }],
    ["advanced", { phase: "regular_season", week: 6 }],
    [null, { phase: "complete", week: 1 }],
  ])("is hidden for level %s at %j", (l, game) => {
    level = l as string | null;
    const { container } = render(<BridgeCard game={game} />);
    expect(container).toBeEmptyDOMElement();
    expect(track.viewed).not.toHaveBeenCalled();
  });
});

describe("SwitchToFullToolsPrompt", () => {
  beforeEach(() => {
    Object.values(track).forEach((m) => m.mockClear());
    setLevel.mockReset();
    setLevel.mockResolvedValue(undefined);
    window.localStorage.clear();
    applySessionUser("u1");
    level = "beginner";
  });

  it("does nothing without a real-league connect", () => {
    const { container } = render(<SwitchToFullToolsPrompt />);
    expect(container).toBeEmptyDOMElement();
    expect(track.offered).not.toHaveBeenCalled();
  });

  it("offers after a connect and switches only when the user taps Switch", async () => {
    noteRealLeagueConnected();
    render(<SwitchToFullToolsPrompt />);
    expect(await screen.findByText("Switch to the full tools?")).toBeInTheDocument();
    expect(track.offered).toHaveBeenCalledWith("beginner");
    expect(setLevel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("switch-accept"));
    await waitFor(() => expect(setLevel).toHaveBeenCalledWith("advanced"));
    await waitFor(() => expect(screen.queryByTestId("switch-prompt")).toBeNull());
    expect(track.accepted).toHaveBeenCalledWith("beginner");
    expect(userGet(SWITCH_OFFER_KEY)).toBeNull();
  });

  it("keeps the prompt when the save fails", async () => {
    setLevel.mockRejectedValue(new Error("nope"));
    noteRealLeagueConnected();
    render(<SwitchToFullToolsPrompt />);
    fireEvent.click(await screen.findByTestId("switch-accept"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(track.accepted).not.toHaveBeenCalled();
  });

  it("remembers Not now and never changes the level", async () => {
    noteRealLeagueConnected();
    render(<SwitchToFullToolsPrompt />);
    fireEvent.click(await screen.findByTestId("switch-dismiss"));
    expect(setLevel).not.toHaveBeenCalled();
    expect(track.dismissed).toHaveBeenCalledWith("beginner");
    expect(userGet(SWITCH_DISMISSED_KEY)).toBe("1");
    noteRealLeagueConnected();
    expect(userGet(SWITCH_OFFER_KEY)).toBeNull();
  });

  it("never shows to an advanced or unanswered account", () => {
    noteRealLeagueConnected();
    for (const l of ["advanced", null]) {
      level = l;
      const { container, unmount } = render(<SwitchToFullToolsPrompt />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    expect(track.offered).not.toHaveBeenCalled();
  });
});
