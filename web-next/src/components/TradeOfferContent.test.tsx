import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OfferCard, TradeOfferContent } from "./TradeOfferContent";
import { ApiError, api, type TradeTargetOffer, type TradeTargetResponse } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getTradeTargetOffers: vi.fn() } };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));

const OFFER: TradeTargetOffer = {
  rank: 1,
  title: "Players and picks",
  send: [
    { kind: "player", id: "p1", label: "My WR", position: "WR", value: 3000 },
    { kind: "pick", id: "2027:2:1", label: "2027 Round 2", position: "PICK", value: 800 },
  ],
  receive: [{ kind: "player", id: "t1", label: "Their RB", position: "RB", value: 3900 }],
  package: {
    send: [
      { asset_type: "player", player_id: "p1", name: "My WR", position: "WR", score: 3000 },
      { asset_type: "pick", label: "2027 Round 2", score: 800 },
    ],
    receive: [{ asset_type: "player", player_id: "t1", name: "Their RB", position: "RB", score: 3900 }],
    value_edge: "",
    confidence: "",
  },
  send_value: 3800,
  receive_value: 3900,
  verdict: "FAIR",
  value_delta: 100,
  lineup_points: 8,
  posture_label: "",
  acceptance: { label: "Likely", reason: "The value is close to even and the return helps their roster." },
  why: ["This adds about 8 lineup points over Weeks 8-17.", "You send 3,800 in value and get 3,900 back."],
  they_gain: "",
  you_gain: "",
};

function respond(partial: Partial<TradeTargetResponse>) {
  vi.mocked(api.getTradeTargetOffers).mockResolvedValue({
    ok: true,
    status: "found",
    offers: [],
    is_premium: true,
    upsell: null,
    ...partial,
  });
}

async function renderContent(playerId = "t1") {
  render(<TradeOfferContent leagueId="L1" leagueName="Dynasty Overlords" playerId={playerId} lens="Dynasty" />);
  await act(async () => {});
}

describe("TradeOfferContent", () => {
  beforeEach(() => {
    vi.mocked(api.getTradeTargetOffers).mockReset();
  });

  it("shows each offer with its why, acceptance read and an Open in Trade Analyzer link", async () => {
    respond({ headline: "1 way to get Their RB from Rivals.", offers: [OFFER] });
    await renderContent();
    expect(api.getTradeTargetOffers).toHaveBeenCalledWith("L1", "t1", "auto", "Dynasty");
    expect(screen.getByTestId("offer-headline")).toHaveTextContent("1 way to get Their RB from Rivals.");
    expect(screen.getAllByTestId("offer-card")).toHaveLength(1);
    expect(screen.getByText("Likely to accept")).toBeInTheDocument();
    // The lineup gain is stated once (the "+8.0 pts" gain line), and the side totals are not said again in a sentence.
    expect(screen.queryByText(/adds about 8 lineup points/)).not.toBeInTheDocument();
    expect(screen.queryByText(/You send 3,800 in value/)).not.toBeInTheDocument();
    expect(screen.getByText(/\+8\.0 pts/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Trade Analyzer" })).toHaveAttribute(
      "href",
      "/trade-analyzer/L1?name=Dynasty+Overlords&send=p1&receive=t1&sendPicks=2027:2:1",
    );
  });

  it("shows the plain-English price line on a closest offer", async () => {
    respond({
      headline: "No clean fit for Their RB, but these are the closest ways to get him from Rivals.",
      offers: [{ ...OFFER, closest: true, price_note: "You'd pay about 700 more than Their RB's value." }],
    });
    await renderContent();
    expect(screen.getByTestId("offer-price-note")).toHaveTextContent("You'd pay about 700 more than Their RB's value.");
    expect(screen.getByTestId("offer-headline")).toHaveTextContent("closest ways to get him");
  });

  it("shows the Pro upsell, not offers, for a locked caller", async () => {
    respond({ status: "locked", is_premium: false, upsell: { title: "Build an offer for any player", body: "Upgrade to Pro to unlock it." } });
    await renderContent();
    expect(screen.queryByTestId("offer-card")).toBeNull();
    expect(screen.getByText("Upgrade to Pro to unlock it.")).toBeInTheDocument();
  });

  it("says why there is no offer, and sends a free agent to Waivers instead of trading", async () => {
    respond({ status: "none", headline: "Every package we tried was too lopsided for one side." });
    await renderContent();
    expect(screen.getByText("Every package we tried was too lopsided for one side.")).toBeInTheDocument();
    expect(screen.queryByTestId("offer-card")).toBeNull();
  });

  it("offers Waivers for a free agent", async () => {
    respond({ status: "not_rostered", headline: "That player is a free agent, so there is no one to trade with. Check Waivers." });
    await renderContent();
    expect(screen.getByRole("button", { name: "Go to Waivers" })).toBeInTheDocument();
  });

  it("retries after a failed request", async () => {
    vi.mocked(api.getTradeTargetOffers).mockRejectedValueOnce(new ApiError(503, "Offers are down for a minute."));
    await renderContent();
    expect(screen.getByText("Offers are down for a minute.")).toBeInTheDocument();
    respond({ offers: [OFFER] });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(screen.getAllByTestId("offer-card")).toHaveLength(1);
  });

  it("never shows a raw error string; an unknown failure gets the plain fallback", async () => {
    vi.mocked(api.getTradeTargetOffers).mockRejectedValueOnce(new Error("x.offers is not iterable"));
    await renderContent();
    expect(screen.queryByText(/not iterable/)).toBeNull();
  });

  it("does not call the API without a target", async () => {
    await renderContent("");
    expect(api.getTradeTargetOffers).not.toHaveBeenCalled();
    expect(screen.getByText("Pick a player on another team to build an offer for.")).toBeInTheDocument();
  });
  it("ignores the earlier target's answer when the newer target answers first", async () => {
    const pending: Array<(value: TradeTargetResponse) => void> = [];
    vi.mocked(api.getTradeTargetOffers).mockImplementation(
      () => new Promise<TradeTargetResponse>((resolve) => pending.push(resolve)),
    );
    const view = render(<TradeOfferContent leagueId="L1" leagueName="Dynasty Overlords" playerId="t1" lens="Dynasty" />);
    view.rerender(<TradeOfferContent leagueId="L1" leagueName="Dynasty Overlords" playerId="t2" lens="Dynasty" />);
    expect(pending).toHaveLength(2);
    const body = { ok: true, status: "found", is_premium: true, upsell: null } as const;
    await act(async () => pending[1]({ ...body, headline: "NEWER", offers: [OFFER] }));
    await act(async () => pending[0]({ ...body, headline: "OLDER", offers: [OFFER] }));
    expect(screen.getByTestId("offer-headline")).toHaveTextContent("NEWER");
  });
});

describe("OfferCard who-gains", () => {
  it("shows what each side gains in the server's words with your lineup points as a Delta, and hides empty sides", () => {
    const withGains = { ...OFFER, you_gain: "Fills your RB2 hole.", they_gain: "Covers their WR depth.", lineup_points: 8 };
    const { unmount } = render(<OfferCard offer={withGains} leagueId="L1" leagueName="Dynasty Overlords" />);
    expect(screen.getByTestId("gain-you")).toHaveTextContent("Fills your RB2 hole.");
    expect(screen.getByTestId("gain-you-delta")).toHaveAttribute("data-delta", "up");
    expect(screen.getByTestId("gain-they")).toHaveTextContent("Covers their WR depth.");
    unmount();
    render(<OfferCard offer={{ ...OFFER, lineup_points: null }} leagueId="L1" leagueName="Dynasty Overlords" />);
    expect(screen.queryByTestId("gain-split")).toBeNull();
  });

  it("does not repeat a gain line the offer's why list already says", () => {
    render(<OfferCard offer={{ ...OFFER, you_gain: OFFER.why[0], lineup_points: null, they_gain: "Covers their WR depth." }} leagueId="L1" leagueName="Dynasty Overlords" />);
    expect(screen.queryByTestId("gain-you")).toBeNull();
    expect(screen.getByTestId("gain-they")).toBeInTheDocument();
  });
});
