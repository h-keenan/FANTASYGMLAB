import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SharedTradesFeed } from "./SharedTradesFeed";
import { ShareToCommunityToggle } from "./ShareToCommunityToggle";
import type { SharedCommunityTrade, TradeVerdict } from "@/lib/api";

const mocks = vi.hoisted(() => ({
  getSharedCommunityTrades: vi.fn(),
  shareCommunityTrade: vi.fn(),
  deleteSharedCommunityTrade: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, ...mocks } };
});

function trade(overrides: Partial<SharedCommunityTrade> = {}): SharedCommunityTrade {
  return {
    id: "t1",
    display_name: "Anonymous",
    send: [{ asset_type: "player", name: "Sender Guy", position: "WR", player_id: "100" }],
    receive: [{ asset_type: "pick", name: "2027 1st" }],
    grade: "ACCEPT",
    band: "LEAN ACCEPT",
    why: "Value gain at a spot of need.",
    created_at: "2026-10-22T00:00:00Z",
    mine: false,
    reactions: {},
    my_reactions: [],
    ...overrides,
  };
}

describe("SharedTradesFeed", () => {
  it("renders nothing when unavailable", () => {
    const { container } = render(
      <SharedTradesFeed available={false} trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows name, grade, why and lets others report (hiding it once the server took it)", async () => {
    const onReport = vi.fn();
    render(<SharedTradesFeed available trades={[trade({ display_name: "Coach Z" })]} onDelete={vi.fn()} onReport={onReport} />);
    expect(screen.getByText("Coach Z")).toBeInTheDocument();
    expect(screen.getByText("LEAN ACCEPT")).toBeInTheDocument();
    expect(screen.getByText("Value gain at a spot of need.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(onReport).toHaveBeenCalledWith("t1");
    await waitFor(() => expect(screen.queryByText("Coach Z")).toBeNull());
  });

  it("keeps the trade and says so when the report was not taken", async () => {
    const onReport = vi.fn().mockResolvedValue(false);
    render(<SharedTradesFeed available trades={[trade({ display_name: "Coach Z" })]} onDelete={vi.fn()} onReport={onReport} />);
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(await screen.findByText("Could not send your report. Try again.")).toBeInTheDocument();
    expect(screen.getByText("Coach Z")).toBeInTheDocument();
  });

  it("lets the owner delete instead of report", () => {
    const onDelete = vi.fn();
    render(<SharedTradesFeed available trades={[trade({ mine: true })]} onDelete={onDelete} onReport={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Report" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);
    expect(onDelete).toHaveBeenCalledWith("t1");
  });
});

describe("SharedTradesFeed reactions", () => {
  const emoji = ["🔥", "😂", "😱", "💀", "📈"];

  it("shows the same five emoji with counts, the viewer's own pressed, with plain accessible names", () => {
    render(
      <SharedTradesFeed
        available
        trades={[trade({ reactions: { "🔥": 3 }, my_reactions: ["🔥"] })]}
        onDelete={vi.fn()}
        onReport={vi.fn()}
        reactions={{ emoji, onReact: vi.fn() }}
      />,
    );
    const fire = screen.getByRole("button", { name: "🔥 3, you reacted. Tap to remove" });
    expect(fire).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "😂. Tap to react" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"))).toHaveLength(5);
  });

  it("calls back with the trade and emoji on a tap", () => {
    const onReact = vi.fn();
    render(<SharedTradesFeed available trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} reactions={{ emoji, onReact }} />);
    fireEvent.click(screen.getByRole("button", { name: "💀. Tap to react" }));
    expect(onReact).toHaveBeenCalledWith("t1", "💀");
  });

  it("shows no reaction buttons when reactions are unavailable or have no emoji", () => {
    const { rerender } = render(<SharedTradesFeed available trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Tap to react/ })).toBeNull();
    rerender(<SharedTradesFeed available trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} reactions={{ emoji: [], onReact: vi.fn() }} />);
    expect(screen.queryByRole("button", { name: /Tap to react/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Report" })).toBeInTheDocument();
  });

  it("puts reactions and Report in one row, and Delete in that row for the owner", () => {
    const { rerender } = render(
      <SharedTradesFeed available trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} reactions={{ emoji, onReact: vi.fn() }} />,
    );
    const row = screen.getByTestId("shared-trade-actions");
    expect(within(row).getByRole("button", { name: "🔥. Tap to react" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Report" })).toBeInTheDocument();
    rerender(<SharedTradesFeed available trades={[trade({ mine: true })]} onDelete={vi.fn()} onReport={vi.fn()} reactions={{ emoji, onReact: vi.fn() }} />);
    expect(within(screen.getByTestId("shared-trade-actions")).getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("says once that a reaction did not save", () => {
    render(<SharedTradesFeed available trades={[trade()]} onDelete={vi.fn()} onReport={vi.fn()} reactError />);
    expect(screen.getByRole("status")).toHaveTextContent("Could not save your reaction. It was undone.");
  });
});

describe("SharedTradesFeed assets", () => {
  it("shows the team under a player, nothing when the team is unknown, and no 'Player' filler", () => {
    render(
      <SharedTradesFeed
        available
        trades={[
          trade({
            send: [
              { asset_type: "player", name: "Sender Guy", position: "WR", player_id: "100", team: "PHI" },
              { asset_type: "player", name: "Unknown Guy", position: "RB", player_id: "101" },
            ],
            receive: [{ asset_type: "pick", name: "2027 1st" }],
          }),
        ]}
        onDelete={vi.fn()}
        onReport={vi.fn()}
      />,
    );
    expect(screen.getByText("PHI")).toBeInTheDocument();
    expect(screen.queryByText("Player")).toBeNull();
    expect(screen.getByText("2027 1st")).toBeInTheDocument();
  });
});

describe("ShareToCommunityToggle", () => {
  const verdict = { ui_verdict: "ACCEPT", band: "LEAN ACCEPT", rationale: "Because." } as TradeVerdict;
  const send = [{ asset_type: "player" as const, player_id: "1", name: "A" }];
  const receive = [{ asset_type: "player" as const, player_id: "2", name: "B" }];

  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
  });

  it("is hidden when the feature is unavailable", async () => {
    mocks.getSharedCommunityTrades.mockResolvedValue({ ok: true, available: false, trades: [] });
    const { container } = render(<ShareToCommunityToggle verdict={verdict} sendAssets={send} receiveAssets={receive} />);
    await waitFor(() => expect(mocks.getSharedCommunityTrades).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("is off by default, sends nothing until Share, and removes on toggle off", async () => {
    mocks.getSharedCommunityTrades.mockResolvedValue({ ok: true, available: true, trades: [] });
    mocks.shareCommunityTrade.mockResolvedValue({ ok: true, trade: trade() });
    mocks.deleteSharedCommunityTrade.mockResolvedValue({ ok: true });
    render(<ShareToCommunityToggle verdict={verdict} sendAssets={send} receiveAssets={receive} />);
    const toggle = await screen.findByRole("switch");
    expect(toggle).not.toBeChecked();
    expect(mocks.shareCommunityTrade).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    // Anonymous by default: no name field until the author opts out.
    expect(screen.getByRole("switch", { name: "Post anonymously" })).toBeChecked();
    expect(screen.queryByLabelText("Display name")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Post anonymously" }));
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Coach Z" } });
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(mocks.shareCommunityTrade).toHaveBeenCalledTimes(1));
    expect(mocks.shareCommunityTrade.mock.calls[0][0]).toMatchObject({
      grade: "ACCEPT",
      band: "LEAN ACCEPT",
      why: "Because.",
      display_name: "Coach Z",
      anonymous: false,
    });

    await screen.findByText(/Shared\./);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(mocks.deleteSharedCommunityTrade).toHaveBeenCalledWith("t1"));
  });

  it("puts the switch back on and says so when stopping the share fails", async () => {
    mocks.getSharedCommunityTrades.mockResolvedValue({ ok: true, available: true, trades: [] });
    mocks.shareCommunityTrade.mockResolvedValue({ ok: true, trade: trade() });
    mocks.deleteSharedCommunityTrade.mockRejectedValue(new Error("down"));
    render(<ShareToCommunityToggle verdict={verdict} sendAssets={send} receiveAssets={receive} />);
    fireEvent.click(await screen.findByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await screen.findByText(/Shared\./);
    fireEvent.click(screen.getByRole("switch"));
    expect(await screen.findByText("Could not stop sharing this trade. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeChecked();
  });
});
