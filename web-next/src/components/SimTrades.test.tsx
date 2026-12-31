import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FRIEND_EXTRAS, FRIEND_LOBBY_OPTIONS } from "@/lib/simFriendFixtures";
import {
  CENTRE_CLOSED,
  CENTRE_EMPTY,
  CENTRE_FULL_ROSTER,
  CENTRE_NORMAL,
  CENTRE_NO_PARTNERS,
  CENTRE_OWN_TRADE,
  CENTRE_PARTNER_IS_COMMISSIONER,
  CENTRE_PAUSED,
  CENTRE_REVIEW_COMMISSIONER,
  CENTRE_REVIEW_MEMBER,
  CENTRE_WITH_PARTNER,
  COUNTERS_NORMAL,
  COUNTERS_QUIET,
  HOME_WITHOUT_TRADES,
  HOME_WITH_TRADES,
  HOME_WITH_TRADES_QUIET,
  LOBBY_TRADES_AS_HOST,
  LOBBY_TRADES_AS_MEMBER,
  OFFER_OUTGOING,
  RES_ACCEPTED,
  RES_ACCEPTED_REVIEW,
  RES_APPROVED,
  RES_CANCELLED,
  RES_CAP,
  RES_CLOSED,
  RES_DECLINED,
  RES_OFFER_CLOSED,
  RES_OFFER_SENT,
  RES_PLAYERS_MOVED,
  RES_ROSTER_FULL,
  RES_ROSTER_FULL_KICKER,
  RES_VETOED,
  RES_WEEK_LOCKED,
  RES_WEEK_MISMATCH,
  THEIR_ROSTER,
} from "@/lib/simFriendTradesFixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  getLeagueTrades: vi.fn(),
  tradeAction: vi.fn(),
  getLeagueHome: vi.fn(),
  getSimLobby: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  editSimLobbySettings: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  putSimLobbyDraftQueue: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  listMySimLobbies: vi.fn(),
  leaveSimLobby: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { localDayTimeText } from "@/lib/simLeagues";
import { FriendTradesRow } from "./SimFriendLeagueParts";
import { SimLeagueDetail } from "./SimLeaguesContent";
import { SimLobbyDetail } from "./SimLobbyContent";
import { SimLeagueTradesPeople } from "./SimTrades";

const ID = HOME_WITH_TRADES.league.id;

/** The centre answers `?partner=` with the partner's roster, and without it with the plain page. */
function centres(plain: object, withPartner: object = CENTRE_WITH_PARTNER) {
  apiMock.getLeagueTrades.mockImplementation((_id: string, partner?: string) => Promise.resolve(partner ? withPartner : plain));
}
const dialog = () => screen.getByRole("dialog");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getSimPoolPlayers.mockResolvedValue({ ok: true, reason: "", players: [], total: 0, page: 1, page_size: 20 });
  apiMock.getSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", pids: [], locked: false });
});

describe("the entry on the league home", () => {
  it("shows one Trades row with the counters, offers for you first, as a link", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_WITH_TRADES);
    render(<SimLeagueDetail id={ID} />);
    const entry = await screen.findByTestId("trades-entry");
    expect(entry).toHaveAttribute("href", `/sim-leagues/${ID}/trades`);
    expect(entry).toHaveTextContent("Trades");
    expect(entry).toHaveTextContent("2 offers for you, 1 offer out");
  });

  it("with nothing waiting it says what the page is for and the deadline", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_WITH_TRADES_QUIET);
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("trades-entry")).toHaveTextContent("Offer players to another manager. Deadline: after week 10");
  });

  it("draws nothing when the server sent no trades block", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_WITHOUT_TRADES);
    render(<SimLeagueDetail id={ID} />);
    await screen.findByTestId("tonight-card");
    expect(screen.queryByTestId("trades-entry")).toBeNull();
  });

  it("the settings summary after the start lists the trade deadline and review", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_WITH_TRADES);
    render(<SimLeagueDetail id={ID} />);
    const rules = await screen.findByTestId("friend-rules");
    expect(rules).toHaveTextContent("Trade deadlineAfter week 10");
    expect(rules).toHaveTextContent("Trade reviewCommissioner");
    fireEvent.click(screen.getByTestId("rule-row-trade_review-toggle"));
    expect(screen.getByTestId("rule-detail-trade_review")).toHaveTextContent("The commissioner can approve or veto every trade");
  });

  it("stands above the table, so an offer that waits is seen first, and tags the number waiting", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_WITH_TRADES);
    render(<SimLeagueDetail id={ID} />);
    const entry = await screen.findByTestId("trades-entry");
    expect(entry.compareDocumentPosition(screen.getByText("Standings")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(entry).getByText("2")).toBeInTheDocument();
  });

  it("draws nothing by itself without a trades block", () => {
    const friend = { ...FRIEND_EXTRAS, is_host: true };
    const { container, rerender } = render(<FriendTradesRow friend={friend} leagueId="L1" trades={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<FriendTradesRow friend={friend} leagueId="L1" trades={COUNTERS_NORMAL} />);
    expect(screen.getByTestId("trades-entry")).toBeInTheDocument();
  });
});

describe("the trade page", () => {
  it("open sections say the state once, in their title; folded ones tag each row with how it ended", async () => {
    centres(CENTRE_NORMAL);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(within(await screen.findByTestId("trades-section-incoming")).queryByText("Your answer")).toBeNull();
    expect(within(screen.getByTestId("trades-section-outgoing")).queryByText("Sent")).toBeNull();
    fireEvent.click(screen.getByTestId("trades-section-league-toggle"));
    expect(await screen.findByText("Done")).toBeInTheDocument();
  });

  it("orders what waits for you, what waits for the commissioner, then your open offers, and folds the rest", async () => {
    centres({ ...CENTRE_NORMAL, waiting: [{ ...OFFER_OUTGOING, id: "w1", direction: "league", status: "review", can: { ...OFFER_OUTGOING.can, cancel: false }, review: { waiting: true, auto_at: "2027-01-13T14:00:00Z", paused: false, text: "" } }] });
    render(<SimLeagueTradesPeople id={ID} />);
    await screen.findByTestId("trades-section-incoming");
    const order = Array.from(document.querySelectorAll("[data-testid^='trades-section-']:not([data-testid$='-toggle'])")).map((n) => n.getAttribute("data-testid"));
    expect(order).toEqual(["trades-section-incoming", "trades-section-waiting", "trades-section-outgoing", "trades-section-league", "trades-section-recent"]);
    expect(within(screen.getByTestId("trades-section-incoming")).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByTestId("trades-section-league-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("trades-section-recent-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Make an offer" })).toBeInTheDocument();
  });

  it("an empty page says so and still offers to make one", async () => {
    centres(CENTRE_EMPTY);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByTestId("trades-none")).toHaveTextContent("No trades yet.");
    expect(screen.getByRole("button", { name: "Make an offer" })).toBeInTheDocument();
  });

  it("closed trading is one plain line from the server and no Make an offer button", async () => {
    centres(CENTRE_CLOSED);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByTestId("trades-closed")).toHaveTextContent("The trade deadline has passed.");
    expect(screen.queryByRole("button", { name: "Make an offer" })).toBeNull();
  });

  it("a paused league says offers stay open", async () => {
    centres(CENTRE_PAUSED);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByTestId("trades-paused")).toHaveTextContent("Offers stay open until games start again.");
  });

  it("with nobody to trade with it says so instead of showing a dead button", async () => {
    centres(CENTRE_NO_PARTNERS);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByTestId("trades-no-offer")).toHaveTextContent("There is nobody to trade with yet.");
    expect(screen.queryByRole("button", { name: "Make an offer" })).toBeNull();
  });

  it("a failed read says try again and reads again", async () => {
    apiMock.getLeagueTrades.mockRejectedValueOnce(new Error("offline"));
    apiMock.getLeagueTrades.mockResolvedValue(CENTRE_NORMAL);
    render(<SimLeagueTradesPeople id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("trades-section-incoming")).toBeInTheDocument();
  });

  it.each([
    ["not_available", "Trades are not open yet"],
    ["league_not_found", "League not found"],
    ["league_not_playing", "Trades are closed"],
  ])("says %s in plain words", async (reason, title) => {
    apiMock.getLeagueTrades.mockResolvedValue({ ok: false, reason });
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByText(title)).toBeInTheDocument();
  });

  it("a member sees their own trade waiting for the commissioner, with when it goes through by itself", async () => {
    centres(CENTRE_REVIEW_MEMBER);
    render(<SimLeagueTradesPeople id={ID} />);
    const section = await screen.findByTestId("trades-section-waiting");
    expect(section).toHaveTextContent("Waiting for the commissioner");
    expect(section).toHaveTextContent("Goes through by itself");
    const at = CENTRE_REVIEW_MEMBER.waiting.flatMap((o) => o.review?.auto_at ?? [])[0];
    expect(section).toHaveTextContent(localDayTimeText(at)); // the reader's own zone
    fireEvent.click(within(section).getAllByRole("button")[0]);
    expect(within(dialog()).getByTestId("trades-review-line")).toHaveTextContent("Waiting for the commissioner.");
    expect(within(dialog()).queryByRole("button", { name: "Approve trade" })).toBeNull();
    expect(within(dialog()).queryByRole("button", { name: "Veto trade" })).toBeNull();
  });

  it("a commissioner's own trade says nobody reviewed it", async () => {
    centres(CENTRE_OWN_TRADE);
    render(<SimLeagueTradesPeople id={ID} />);
    await screen.findByTestId("trades-section-recent");
    fireEvent.click(screen.getByTestId("trades-section-recent-toggle"));
    fireEvent.click(await screen.findByTestId("trade-offer-o-own-1"));
    expect(within(dialog()).getByTestId("trades-review-line")).toHaveTextContent("The commissioner is one of the two managers, so nobody reviews this trade.");
  });
});

describe("an offer sent to you", () => {
  const open = async (id = "o-in-1", centre: object = CENTRE_NORMAL) => {
    centres(centre);
    render(<SimLeagueTradesPeople id={ID} />);
    fireEvent.click(await screen.findByTestId(`trade-offer-${id}`));
  };

  it("shows who leaves and who arrives with the fairness read, and one main button", async () => {
    await open();
    const d = dialog();
    expect(within(d).getByTestId("trades-side-You send")).toHaveTextContent("Dante Rook");
    expect(within(d).getByTestId("trades-side-You get")).toHaveTextContent("Silas Kane");
    expect(d).toHaveTextContent("By the league's market values this trade looks about even.");
    expect(d).toHaveTextContent("It runs out after week 4.");
    expect(within(d).getByRole("button", { name: "Accept trade" })).toBeInTheDocument();
    expect(within(d).getByRole("button", { name: "Counter" })).toBeInTheDocument();
    expect(within(d).getByRole("button", { name: "Decline" })).toBeInTheDocument();
    expect(within(d).queryByRole("button", { name: "Cancel offer" })).toBeNull();
  });

  it("accepting asks first, saying who leaves, who arrives and who is dropped, and sends the week and a command id", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_ACCEPTED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    const confirm = within(dialog()).getByTestId("trades-confirm");
    expect(confirm).toHaveTextContent("You send Dante Rook.");
    expect(confirm).toHaveTextContent("Blitz Bros sends Silas Kane.");
    expect(apiMock.tradeAction).not.toHaveBeenCalled();
    const go = within(confirm).getByRole("button", { name: "Accept trade" });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalledTimes(1));
    const [lid, route, body] = apiMock.tradeAction.mock.calls[0];
    expect(lid).toBe(ID);
    expect(route).toBe("o-in-1/accept");
    expect(body).toMatchObject({ expected_week: 3 });
    expect(body.command_id).toMatch(/^c-/);
    expect(await within(dialog()).findByTestId("trades-done")).toHaveTextContent("The trade is done.");
  });

  it("Back from the confirm sends nothing", async () => {
    await open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Back" }));
    expect(within(dialog()).getByTestId("trades-offer")).toBeInTheDocument();
    expect(apiMock.tradeAction).not.toHaveBeenCalled();
  });

  it("a trade that needs a drop asks for exactly that many in the same sheet, then lists them in the confirm", async () => {
    await open("o-in-2");
    const d = dialog();
    const accept = within(d).getByRole("button", { name: "Accept trade" });
    expect(accept).toBeDisabled();
    const drops = within(d).getByTestId("trades-drops");
    expect(drops).toHaveTextContent("Pick 1 player to drop.");
    fireEvent.click(within(drops).getByRole("button", { name: /Theo Marsh/ }));
    expect(within(d).getByRole("button", { name: "Accept trade" })).toBeEnabled();
    fireEvent.click(within(d).getByRole("button", { name: "Accept trade" }));
    expect(within(d).getByTestId("trades-confirm")).toHaveTextContent("You drop Theo Marsh.");
    apiMock.tradeAction.mockResolvedValue(RES_ACCEPTED);
    fireEvent.click(within(d).getAllByRole("button", { name: "Accept trade" })[0]);
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalled());
    expect(apiMock.tradeAction.mock.calls[0][2].drops).toEqual(["p5"]);
  });

  it("when the league reviews trades, an accepted trade says it now waits for the commissioner", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_ACCEPTED_REVIEW);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    const done = await within(dialog()).findByTestId("trades-done");
    expect(done).toHaveTextContent("You both agreed. The trade now waits for the commissioner.");
    expect(done).toHaveTextContent(localDayTimeText(RES_ACCEPTED_REVIEW.auto_at)); // the reader's own zone
  });

  it("the confirm tells the person the commissioner looks first, or that nobody does when the commissioner is in it", async () => {
    await open("o-in-1", { ...CENTRE_NORMAL, rules: CENTRE_REVIEW_MEMBER.rules });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    expect(within(dialog()).getByTestId("trades-confirm")).toHaveTextContent("The commissioner looks at this trade first.");
  });

  it("declines straight away", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_DECLINED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalled());
    expect(apiMock.tradeAction.mock.calls[0][1]).toBe("o-in-1/decline");
    expect(apiMock.tradeAction.mock.calls[0][2]).toEqual({ command_id: expect.stringMatching(/^c-/) });
    expect(await within(dialog()).findByTestId("trades-done")).toHaveTextContent("Offer declined.");
  });

  it("counter opens the maker with the mirror of the offer at the review step", async () => {
    await open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Counter" }));
    const maker = await screen.findByTestId("trades-review");
    expect(within(maker).getByTestId("trades-side-You send")).toHaveTextContent("Dante Rook");
    expect(within(maker).getByTestId("trades-side-You get")).toHaveTextContent("Silas Kane");
    apiMock.tradeAction.mockResolvedValue(RES_OFFER_SENT);
    fireEvent.click(within(maker).getByRole("button", { name: "Send counter offer" }));
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalled());
    expect(apiMock.tradeAction.mock.calls[0][1]).toBe("o-in-1/counter");
    expect(apiMock.tradeAction.mock.calls[0][2]).toMatchObject({ give: ["p2"], get: ["q2"], expected_week: 3 });
  });

  it("a lost connection keeps the choice and reuses the command id on the next try", async () => {
    await open();
    apiMock.tradeAction.mockRejectedValueOnce(new Error("offline"));
    apiMock.tradeAction.mockResolvedValueOnce(RES_ACCEPTED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    expect(await within(dialog()).findByRole("alert")).toBeInTheDocument();
    expect(within(dialog()).getByTestId("trades-confirm")).toBeInTheDocument();
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalledTimes(2));
    expect(apiMock.tradeAction.mock.calls[1][2].command_id).toBe(apiMock.tradeAction.mock.calls[0][2].command_id);
  });

  it("a roster that is too full on the server's side lands back on the drop picker with the exact number", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_ROSTER_FULL);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    await waitFor(() => expect(within(dialog()).getByTestId("trades-drops")).toBeInTheDocument());
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("Name 1 player to drop.");
    expect(within(dialog()).getByRole("button", { name: "Accept trade" })).toBeDisabled();
  });

  it("an offer that is no longer open says so and the page reads again", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_OFFER_CLOSED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Decline" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("That offer is no longer open.");
    await waitFor(() => expect(apiMock.getLeagueTrades.mock.calls.length).toBeGreaterThan(1));
  });

  it("a changed week reads the page again and says why", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_WEEK_MISMATCH);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("The week changed since you looked.");
    await waitFor(() => expect(apiMock.getLeagueTrades.mock.calls.length).toBeGreaterThan(1));
  });

  it("closed trading says so and nothing is sent twice", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_CLOSED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Accept trade" }));
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Accept trade" })[0]);
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("The trade deadline has passed.");
    expect(apiMock.tradeAction).toHaveBeenCalledTimes(1);
  });
});

describe("an offer you sent", () => {
  it("can be cancelled and has no accept button", async () => {
    centres(CENTRE_NORMAL);
    render(<SimLeagueTradesPeople id={ID} />);
    fireEvent.click(await screen.findByTestId("trade-offer-o-out-1"));
    expect(within(dialog()).queryByRole("button", { name: "Accept trade" })).toBeNull();
    expect(dialog()).toHaveTextContent("clearly favors Hail Mary FC");
    apiMock.tradeAction.mockResolvedValue(RES_CANCELLED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel offer" }));
    await waitFor(() => expect(apiMock.tradeAction.mock.calls[0][1]).toBe("o-out-1/cancel"));
    expect(await within(dialog()).findByTestId("trades-done")).toHaveTextContent("Offer cancelled.");
  });
});

describe("the commissioner's review", () => {
  const open = async () => {
    centres(CENTRE_REVIEW_COMMISSIONER);
    render(<SimLeagueTradesPeople id={ID} />);
    expect(await screen.findByTestId("trades-section-waiting")).toHaveTextContent("Waiting for you to review");
    fireEvent.click(screen.getByTestId("trade-offer-o-wait-1"));
  };

  it("approving asks first and sends the week", async () => {
    await open();
    expect(within(dialog()).getByRole("button", { name: "Approve trade" })).toBeInTheDocument();
    apiMock.tradeAction.mockResolvedValue(RES_APPROVED);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Approve trade" }));
    expect(within(dialog()).getByTestId("trades-confirm")).toHaveTextContent("Blitz Bros sends Orrin Tate.");
    expect(apiMock.tradeAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Approve trade" })[0]);
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalled());
    expect(apiMock.tradeAction.mock.calls[0][1]).toBe("o-wait-1/approve");
    expect(apiMock.tradeAction.mock.calls[0][2]).toMatchObject({ expected_week: 3 });
    expect(await within(dialog()).findByTestId("trades-done")).toHaveTextContent("Trade approved.");
  });

  it("vetoing is the red button and asks first", async () => {
    await open();
    apiMock.tradeAction.mockResolvedValue(RES_VETOED);
    const veto = within(dialog()).getByRole("button", { name: "Veto trade" });
    expect(veto.className).toMatch(/danger|red|error/i);
    fireEvent.click(veto);
    expect(within(dialog()).getByTestId("trades-confirm")).toHaveTextContent("The trade is called off and nobody moves.");
    expect(apiMock.tradeAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "Veto trade" })[0]);
    await waitFor(() => expect(apiMock.tradeAction.mock.calls[0][1]).toBe("o-wait-1/veto"));
    expect(await within(dialog()).findByTestId("trades-done")).toHaveTextContent("Trade vetoed.");
  });

  it("decline and counter are not shown for a trade between two other managers", async () => {
    await open();
    expect(within(dialog()).queryByRole("button", { name: "Decline" })).toBeNull();
    expect(within(dialog()).queryByRole("button", { name: "Counter" })).toBeNull();
  });
});

describe("making an offer", () => {
  const start = async (centre: object = CENTRE_NORMAL, partnerCentre: object = CENTRE_WITH_PARTNER) => {
    centres(centre, partnerCentre);
    render(<SimLeagueTradesPeople id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Make an offer" }));
    await screen.findByTestId("trades-partners");
  };
  const pickPartner = async (id = "t2") => {
    fireEvent.click(screen.getByTestId(`trades-partner-${id}`));
    await screen.findByTestId("trades-pick");
  };
  const row = (name: RegExp) => within(dialog()).getByRole("button", { name });

  it("lists the managers with their logo, never an AI GM, and greys out a pair that is full", async () => {
    await start({ ...CENTRE_NORMAL, partners: [{ team_id: "t2", name: "Blitz Bros", is_commissioner: true, open_between: 2 }, { team_id: "t3", name: "Hail Mary FC", is_commissioner: false, open_between: 1 }] });
    const full = screen.getByTestId("trades-partner-t2");
    expect(full).toHaveTextContent("You already have 2 open offers with this team.");
    expect(full).toHaveTextContent("Commissioner");
    fireEvent.click(full);
    expect(screen.queryByTestId("trades-pick")).toBeNull();
    expect(screen.getByTestId("trades-partner-t3")).toHaveTextContent("1 open offer between you");
  });

  it("picks players from both rosters, keeps them visible and sums each side", async () => {
    await start();
    await pickPartner();
    expect(screen.getByTestId("trades-totals")).toHaveTextContent("You send: Nobody yet");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.click(row(/Cole Hanley/));
    fireEvent.click(row(/Marcus Vale/));
    expect(screen.getByTestId("trades-totals")).toHaveTextContent("You send: 2 players, 32.5 projected points");
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You get" }));
    fireEvent.click(row(/Silas Kane/));
    expect(screen.getByTestId("trades-totals")).toHaveTextContent("You get: 1 player, 16.9 projected points");
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You send" }));
    expect(within(dialog()).getAllByText("Picked")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("shows position, team, bye week and projection on every row", async () => {
    await start();
    await pickPartner();
    const r = row(/Marcus Vale/);
    expect(r).toHaveTextContent("DAL");
    expect(r).toHaveTextContent("Bye 7");
    expect(r).toHaveTextContent("21.4 proj");
  });

  it("stops at four players a side and says so", async () => {
    await start();
    await pickPartner();
    for (const n of [/Marcus Vale/, /Dante Rook/, /Eli Brandt/, /Cole Hanley/]) fireEvent.click(row(n));
    fireEvent.click(row(/Theo Marsh/));
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("A trade can have at most 4 players on a side.");
    expect(within(dialog()).getAllByText("Picked")).toHaveLength(4);
  });

  it("reviews, then sends once with the week, the partner and a command id, and shows the fairness read", async () => {
    await start();
    await pickPartner();
    fireEvent.click(row(/Cole Hanley/));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You get" }));
    fireEvent.click(row(/Silas Kane/));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const review = await screen.findByTestId("trades-review");
    expect(review).toHaveTextContent("It runs out after week 4.");
    expect(within(review).queryByTestId("trades-drops")).toBeNull();
    apiMock.tradeAction.mockResolvedValue(RES_OFFER_SENT);
    const send = within(review).getByRole("button", { name: "Send offer" });
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalledTimes(1));
    const [lid, route, body] = apiMock.tradeAction.mock.calls[0];
    expect([lid, route]).toEqual([ID, "offer"]);
    expect(body).toMatchObject({ expected_week: 3, partner: "t2", give: ["p4"], get: ["q2"] });
    expect(body.command_id).toMatch(/^c-/);
    expect(body.drops).toBeUndefined();
    const done = await within(dialog()).findByTestId("trades-done");
    expect(done).toHaveTextContent("Offer sent to Blitz Bros.");
  });

  it("with a full roster a two for one asks for a drop and sends exactly that", async () => {
    await start(CENTRE_FULL_ROSTER, CENTRE_FULL_ROSTER);
    await pickPartner();
    fireEvent.click(row(/Cole Hanley/));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You get" }));
    fireEvent.click(row(/Silas Kane/));
    fireEvent.click(row(/Jonah Reyes/));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const review = await screen.findByTestId("trades-review");
    expect(within(review).getByTestId("trades-drops")).toHaveTextContent("Pick 1 player to drop.");
    expect(within(review).getByRole("button", { name: "Send offer" })).toBeDisabled();
    fireEvent.click(within(within(review).getByTestId("trades-drops")).getByRole("button", { name: /Theo Marsh/ }));
    apiMock.tradeAction.mockResolvedValue(RES_OFFER_SENT);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalled());
    expect(apiMock.tradeAction.mock.calls[0][2].drops).toEqual(["p5"]);
  });

  it("tells the person when the commissioner is the other manager, so nobody reviews", async () => {
    await start(CENTRE_PARTNER_IS_COMMISSIONER, CENTRE_PARTNER_IS_COMMISSIONER);
    await pickPartner();
    fireEvent.click(row(/Cole Hanley/));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You get" }));
    fireEvent.click(row(/Silas Kane/));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByTestId("trades-review")).toHaveTextContent("The commissioner is one of the two managers, so nobody reviews this trade.");
  });

  const toReview = async () => {
    await start();
    await pickPartner();
    fireEvent.click(row(/Cole Hanley/));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "You get" }));
    fireEvent.click(row(/Silas Kane/));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    return screen.findByTestId("trades-review");
  };

  it("the server's full roster answer lands on review asking for exactly that many drops, and keeps the choices", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockResolvedValue(RES_ROSTER_FULL);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await screen.findByTestId("trades-drops")).toHaveTextContent("Pick 1 player to drop.");
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("Name 1 player to drop.");
    expect(within(dialog()).getByTestId("trades-side-You send")).toHaveTextContent("Cole Hanley");
    expect(within(dialog()).getByRole("button", { name: "Send offer" })).toBeDisabled();
  });

  it("a kicker or defense clash says which position the drop must include", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockResolvedValue(RES_ROSTER_FULL_KICKER);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await screen.findByTestId("trades-drops")).toHaveTextContent("It must include a K.");
  });

  it("a changed week stays on review, reads the page again and keeps the choices", async () => {
    const review = await toReview();
    const before = apiMock.getLeagueTrades.mock.calls.length;
    apiMock.tradeAction.mockResolvedValue(RES_WEEK_MISMATCH);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("The week changed since you looked.");
    expect(screen.getByTestId("trades-review")).toBeInTheDocument();
    await waitFor(() => expect(apiMock.getLeagueTrades.mock.calls.length).toBeGreaterThan(before));
    expect(within(dialog()).getByTestId("trades-side-You get")).toHaveTextContent("Silas Kane");
  });

  it("moved players land on the pick step with the moved ones taken off", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockResolvedValue(RES_PLAYERS_MOVED);
    apiMock.getLeagueTrades.mockImplementation((_id: string, partner?: string) =>
      Promise.resolve(partner ? { ...CENTRE_WITH_PARTNER, partner: { team_id: "t2", name: "Blitz Bros", roster: { ...THEIR_ROSTER, players: THEIR_ROSTER.players.filter((p) => p.id !== "q2") } } } : CENTRE_NORMAL),
    );
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await screen.findByTestId("trades-pick")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("trades-totals")).toHaveTextContent("You get: Nobody yet"));
    expect(screen.getByTestId("trades-totals")).toHaveTextContent("You send: 1 player");
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("Those players have moved");
  });

  it("a locked game keeps everything and asks to try again", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockResolvedValue(RES_WEEK_LOCKED);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Trades are closed until it has been played.");
    expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled();
  });

  it("a cap says so in the server's words and keeps the choices for Back", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockResolvedValue(RES_CAP);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("You and that team can have at most 2 open offers between you.");
    expect(within(dialog()).getByTestId("trades-side-You send")).toHaveTextContent("Cole Hanley");
  });

  it("a lost connection says try again, keeps the choices and reuses the command id", async () => {
    const review = await toReview();
    apiMock.tradeAction.mockRejectedValueOnce(new Error("offline"));
    apiMock.tradeAction.mockResolvedValueOnce(RES_OFFER_SENT);
    fireEvent.click(within(review).getByRole("button", { name: "Send offer" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Try again");
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalledTimes(2));
    expect(apiMock.tradeAction.mock.calls[1][2].command_id).toBe(apiMock.tradeAction.mock.calls[0][2].command_id);
  });

  it("Back from review returns to the picks with them still chosen", async () => {
    const review = await toReview();
    fireEvent.click(within(review).getByRole("button", { name: "Back" }));
    expect(await screen.findByTestId("trades-pick")).toBeInTheDocument();
    expect(screen.getByTestId("trades-totals")).toHaveTextContent("You send: 1 player");
  });
});

describe("the lobby's trade rules, before the start", () => {
  const lobbyAnswer = (l: object) => ({ ok: true, reason: "", lobby: l });

  it("the host picks a deadline and who reviews, in short pills with a note under each", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_TRADES_AS_HOST));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [], lobby: LOBBY_TRADES_AS_HOST });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).toHaveTextContent("Trade deadlineAfter week 10");
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    const deadline = await screen.findByRole("tablist", { name: "Trade deadline" });
    expect(within(deadline).getAllByRole("tab").map((t) => t.textContent)).toEqual(["6", "8", "10", "12", "None"]);
    expect(screen.getByTestId("friend-note-trade_deadline")).toHaveTextContent("After week 10");
    fireEvent.click(within(deadline).getByRole("tab", { name: "None" }));
    expect(screen.getByTestId("friend-note-trade_deadline")).toHaveTextContent("No deadline until the playoffs");
    fireEvent.click(within(screen.getByRole("tablist", { name: "Trade review" })).getByRole("tab", { name: "Commissioner" }));
    expect(screen.getByTestId("friend-note-trade_review")).toHaveTextContent("The commissioner can approve or veto every trade");
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalled());
    const body = apiMock.editSimLobbySettings.mock.calls[0][1];
    expect(body.trade_deadline).toBe("none");
    expect(body.trade_review).toBe("commissioner");
  });

  it("a member reads both in the settings summary and cannot edit them", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_TRADES_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    const rules = await screen.findByTestId("friend-rules");
    expect(rules).toHaveTextContent("Trade deadlineAfter week 8");
    expect(rules).toHaveTextContent("Trade reviewCommissioner");
    fireEvent.click(screen.getByTestId("rule-row-trade_review-toggle"));
    expect(screen.getByTestId("rule-detail-trade_review")).toHaveTextContent("The commissioner can approve or veto every trade");
    expect(screen.queryByRole("button", { name: "Edit settings" })).toBeNull();
  });

  it("with the rules missing the editor draws no trade pills", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_TRADES_AS_HOST, rules: { ...LOBBY_TRADES_AS_HOST.rules, trade_deadline: undefined, trade_review: undefined } }));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    await screen.findByTestId("friend-settings-editor");
    expect(screen.queryByRole("tablist", { name: "Trade deadline" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Trade review" })).toBeNull();
  });
});
