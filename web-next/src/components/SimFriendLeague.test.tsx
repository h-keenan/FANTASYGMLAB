import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetSharedCount } from "@/components/friends/useFriends";
import { resetAccountCaches } from "@/lib/accountCaches";
import {
  FRIEND_EXTRAS,
  FRIEND_LOBBY_OPTIONS,
  LEAGUE_HOME_DRAFTING,
  LEAGUE_HOME_PLAYING,
  LOBBY_AS_HOST,
  LOBBY_AS_MEMBER,
  LOBBY_AS_VISITOR,
  FRIEND_CHANGES,
  LOBBY_DRAFTING,
  LOBBY_OWN_COPY,
  LOBBY_PLAYING,
} from "@/lib/simFriendFixtures";
import { LOBBY_RULES } from "@/lib/simFriendCommissionerFixtures";
import type { SimLobby } from "@/lib/simLobby";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  listSimLobbies: vi.fn(),
  listMySimLobbies: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  getSimLobby: vi.fn(),
  createSimLobby: vi.fn(),
  joinSimLobby: vi.fn(),
  leaveSimLobby: vi.fn(),
  deleteSimLobby: vi.fn(),
  startSimLobby: vi.fn(),
  enterSimLobby: vi.fn(),
  editSimLobbySettings: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  putSimLobbyDraftQueue: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  listMyLeagues: vi.fn(),
  listOpenLeagues: vi.fn(),
  getLeagueHome: vi.fn(),
  getLeagueRank: vi.fn(),
  getGauntlet: vi.fn(),
  getFriendsCount: vi.fn(),
  getFriendInviteSheet: vi.fn(),
  leaveLeague: vi.fn(),
  sendLeagueCommand: vi.fn(),
  setSimLobbyTeamName: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueDetail, SimLeaguesHome } from "./SimLeaguesContent";
import { SimLobbyCreate, SimLobbyDetail, SimLobbyHub } from "./SimLobbyContent";

const ID = LOBBY_DRAFTING.league_id as string;
const PLAYERS = [
  { id: "p1", headshot_id: "p1", name: "Ada Receiver", pos: "WR", team: "SEA", age: 24, projection: 17.2, adp: 3, bye_week: 9 },
  { id: "p2", headshot_id: "p2", name: "Bo Runner", pos: "RB", team: "DAL", age: 26, projection: 15.1, adp: 5, bye_week: 7 },
];

/** One pill of one named group of pills ("Bench", "Teams"), since the same number can sit in two groups. */
function pill(group: string, name: string): HTMLElement {
  return within(screen.getByRole("tablist", { name: group })).getByRole("tab", { name });
}

function lobbyAnswer(l: SimLobby) {
  return { ok: true, reason: "", lobby: l };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSharedCount(); // the header count is shared for a few seconds: no test reads the one before it
  resetAccountCaches(); // a half-filled form is kept in memory on purpose: no test starts with the one before it
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getSimPoolPlayers.mockResolvedValue({ ok: true, reason: "", players: PLAYERS, total: 2, page: 1, page_size: 20 });
  apiMock.getSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", pids: [], locked: false });
  apiMock.putSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", queued: 1 });
  apiMock.getLeagueRank.mockResolvedValue({ ok: true, reason: "", has_rank: false });
  apiMock.getGauntlet.mockRejectedValue({ status: 404, message: "Not Found" }); // The Gauntlet is off here: its card draws nothing
});

afterEach(() => vi.useRealTimers());

describe("create a friend lobby", () => {
  it("keeps the settings folded to one line with defaults, and sends none when nothing was changed", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.createSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyCreate />);
    expect(await screen.findByTestId("friend-settings-line")).toHaveTextContent("12 teams, 48-hour weeks, standard settings");
    expect(screen.queryByTestId("friend-settings-fields")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/K7QX2M"));
    expect(apiMock.createSimLobby.mock.calls[0][0]).toEqual({ name: "Sunday Scaries", visibility: "invite", week_hours: 48, teams: 12, team_name: undefined });
  });

  it("opens the controls the solo setup uses and sends only the changed settings", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.createSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyCreate />);
    fireEvent.click(await screen.findByRole("button", { name: "Change settings" }));
    expect(screen.getByTestId("friend-settings-fields")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Half PPR" }));
    expect(screen.getByTestId("friend-note-scoring")).toHaveTextContent("Half PPR (half a point per catch)");
    fireEvent.click(screen.getByRole("switch", { name: "Superflex" }));
    fireEvent.click(pill("Bench", "8"));
    expect(screen.getByTestId("friend-settings-line")).toHaveTextContent("12 teams, 48-hour weeks, Half PPR, superflex: on, bench: 8");
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(apiMock.createSimLobby).toHaveBeenCalled());
    expect(apiMock.createSimLobby.mock.calls[0][0].settings).toEqual({ scoring: "half", superflex: true, bench: 8 });
  });

  it("shows a refused value at its own control and keeps every choice", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.createSimLobby.mockResolvedValue({ ok: false, reason: "setting_not_available", message: "Custom scoring is not available in a shared league. Pick one of the scoring presets.", fields: ["scoring"] });
    render(<SimLobbyCreate />);
    fireEvent.click(await screen.findByRole("button", { name: "Change settings" }));
    fireEvent.click(screen.getByRole("tab", { name: "Standard" }));
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Keep Me" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    const alert = await screen.findByText(/Custom scoring is not available/);
    expect(alert).toHaveAttribute("role", "alert");
    expect(screen.getByRole("tab", { name: "Standard" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByPlaceholderText("Sunday Scaries")).toHaveValue("Keep Me");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the solo validator's message (a 422) at the control it names, and keeps the choices", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.createSimLobby.mockRejectedValue({ status: 422, message: "bench must be between 4 and 10." });
    render(<SimLobbyCreate />);
    fireEvent.click(await screen.findByRole("button", { name: "Change settings" }));
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Keep Me" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByText("bench must be between 4 and 10.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create league" })).toBeEnabled();
  });

  it("with the server flag off there are no settings and the form is today's form", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue({ ...FRIEND_LOBBY_OPTIONS, friend_settings: undefined });
    render(<SimLobbyCreate />);
    expect(await screen.findByText("48h: a 17 week season runs about 34 days.")).toBeInTheDocument();
    expect(screen.queryByText("League settings")).toBeNull();
    expect(screen.queryByRole("button", { name: "Change settings" })).toBeNull();
  });

  it.each([
    ["premium_required", "Creating a league needs Pro. Joining is free."],
    ["friend_leagues_unavailable", "Friends leagues are not available right now. Try again later."],
    ["sim_storage_unavailable", "Friends leagues are not available yet. Try again later."],
  ])("says %s in plain words and stays on the form", async (reason, text) => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.createSimLobby.mockResolvedValue({ ok: false, reason });
    render(<SimLobbyCreate />);
    fireEvent.change(await screen.findByPlaceholderText("Sunday Scaries"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe("a lobby before the start: the commissioner's tools and your own team name", () => {
  it("the commissioner gets the running league's tools page as a link, and everybody changes their own team name", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    apiMock.setSimLobbyTeamName.mockResolvedValue({ ok: true, reason: "", team_name: "Hosts United" });
    render(<SimLobbyDetail code="K7QX2M" />);
    const entry = await screen.findByTestId("commissioner-entry");
    expect(entry).toHaveAttribute("href", "/sim-lobby/K7QX2M/commissioner");
    const box = within(await screen.findByTestId("lobby-team-name")).getByRole("textbox");
    expect(screen.getByRole("button", { name: "Save team name" })).toBeDisabled();
    fireEvent.change(box, { target: { value: "Hosts United" } });
    fireEvent.click(screen.getByRole("button", { name: "Save team name" }));
    await waitFor(() => expect(apiMock.setSimLobbyTeamName).toHaveBeenCalledWith("K7QX2M", "Hosts United"));
  });

  it("says when the first game will be, in the reader's own zone", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("lobby-first-game")).toHaveTextContent(/^The first game is \w{3}, \w{3} \d+ at \d+:\d\d [AP]M/);
  });

  it("a member has the team name box and no commissioner tools", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("lobby-team-name")).toBeInTheDocument();
    expect(screen.queryByTestId("commissioner-entry")).toBeNull();
  });
});

describe("a lobby before the start: Invite friends", () => {
  it("friends on: Invite friends is the button and its sheet has Share a link instead; the share link stays one tap away", async () => {
    apiMock.getFriendsCount.mockResolvedValue({ ok: true, reason: "", count: 0, requests: 0, league_invites: 0 });
    apiMock.getFriendInviteSheet.mockResolvedValue({ ok: true, reason: "", lobby: { name: "Sunday Scaries", code: "K7QX2M", seats_total: 12, seats_filled: 3, seats_open: 9 }, friends: [{ username: "foxden", crest_seed: "s", state: "can_invite", sub: "Played 3 seasons with you" }] });
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    const invite = await screen.findByRole("button", { name: "Invite friends" });
    expect(screen.queryByRole("button", { name: "Share link" })).toBeNull();
    fireEvent.click(invite);
    const sheet = await screen.findByTestId("invite-sheet");
    expect(await within(sheet).findByRole("button", { name: "@foxden, not picked" })).toBeInTheDocument();
    expect(apiMock.getFriendInviteSheet).toHaveBeenCalledWith("K7QX2M");
    expect(within(sheet).getByRole("button", { name: "Share a link instead" })).toBeInTheDocument();
  });

  it.each([
    ["a 404", () => apiMock.getFriendsCount.mockRejectedValue(Object.assign(new Error("x"), { status: 404 }))],
    ["friends_unavailable", () => apiMock.getFriendsCount.mockResolvedValue({ ok: false, reason: "friends_unavailable" })],
  ])("friends off (%s): no Invite friends button and no sheet, the lobby keeps its Share link", async (_name, arrange) => {
    arrange();
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: "Share link" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invite friends" })).toBeNull();
    expect(apiMock.getFriendInviteSheet).not.toHaveBeenCalled();
  });
});

describe("the create form is four cards and a settings card", () => {
  it("shows Who can join, Your league, Pace and League settings, each with a glyph, a title and a summary that follows the choices", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    render(<SimLobbyCreate />);
    const who = await screen.findByTestId("lobby-card-who");
    const mine = screen.getByTestId("lobby-card-league");
    const pace = screen.getByTestId("lobby-card-pace");
    const settings = screen.getByTestId("friend-settings-block");
    for (const [card, title] of [[who, "Who can join"], [mine, "Your league"], [pace, "Pace"], [settings, "League settings"]] as const) {
      expect(within(card).getByRole("heading", { name: title })).toBeInTheDocument();
      expect(within(card).getByTestId("glyph-chip")).toHaveAttribute("aria-hidden", "true");
    }
    // Reading order is the order of the cards, and nothing but the create button follows them.
    const order = [who, mine, pace, settings];
    order.slice(1).forEach((card, i) => expect(order[i].compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(who).toHaveTextContent("Invite only");
    expect(mine).toHaveTextContent("No name yet, your team, 12 teams");
    expect(pace).toHaveTextContent("Standard, 48-hour weeks");
    fireEvent.click(within(who).getByRole("tab", { name: "Public lobby" }));
    expect(who).toHaveTextContent("Public lobby");
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.change(screen.getByPlaceholderText("Your Team"), { target: { value: "Blitz Bros" } });
    fireEvent.click(within(mine).getByRole("tab", { name: "10" }));
    expect(mine).toHaveTextContent("Sunday Scaries, Blitz Bros, 10 teams");
    fireEvent.click(within(pace).getByRole("tab", { name: "24 hours" }));
    expect(pace).toHaveTextContent("24-hour weeks");
    // Every control is still there and still sends the same call.
    apiMock.createSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(apiMock.createSimLobby).toHaveBeenCalled());
    expect(apiMock.createSimLobby.mock.calls[0][0]).toEqual({ name: "Sunday Scaries", visibility: "public", week_hours: 24, teams: 10, team_name: "Blitz Bros" });
  });
});

describe("the waiting room is cards and rows", () => {
  it("fills the seat bar with people, names the AI, and puts the code on the spots-taken line", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    const seats = await screen.findByTestId("lobby-seats-card");
    expect(within(seats).getByRole("heading", { name: "Seats" })).toBeInTheDocument();
    const segments = within(seats).getAllByTestId("seat-bar")[0].children;
    expect(segments).toHaveLength(12);
    expect(Array.from(segments).filter((n) => n.getAttribute("data-filled") === "true")).toHaveLength(3);
    expect(seats).toHaveTextContent("3 of 12 spots taken");
    expect(screen.getByTestId("lobby-seats-legend")).toHaveTextContent("3 people, 9 AI");
    expect(within(seats).getByTestId("lobby-code")).toHaveTextContent("K7QX2M");
    expect(screen.getByRole("button", { name: "Start the league" })).toBeEnabled();
    expect(screen.getByTestId("lobby-seats-card").querySelector("[data-testid=seat-bar]")).toHaveAttribute("aria-hidden", "true");
  });

  it("lists the league settings as glyph, short name and short value rows, with the server's sentence one tap away", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_AS_HOST, rules: { ...LOBBY_RULES, trade_deadline: { current: 10, text: "After week 10", editable: true, choices: [] }, trade_review: { current: "none", text: "No trade review", editable: true, choices: [] } } as SimLobby["rules"] }));
    render(<SimLobbyDetail code="K7QX2M" />);
    const rules = await screen.findByTestId("friend-rules");
    expect(rules).toHaveTextContent("Teams12");
    expect(rules).toHaveTextContent("Week48 hours");
    expect(rules).toHaveTextContent("ScoringPPR");
    expect(rules).toHaveTextContent("Playoffs6 teams");
    expect(rules).toHaveTextContent("Trade deadlineAfter week 10");
    expect(rules).toHaveTextContent("Trade reviewNo review");
    expect(within(rules).getAllByTestId("glyph-chip").length).toBeGreaterThanOrEqual(6);
    // Tap Scoring: the server's full sentence appears, and only then.
    expect(screen.queryByTestId("rule-detail-scoring")).toBeNull();
    fireEvent.click(screen.getByTestId("rule-row-scoring-toggle"));
    expect(screen.getByTestId("rule-detail-scoring")).toHaveTextContent("PPR (a point per catch)");
    // "All settings" keeps the rest in the same rows.
    fireEvent.click(screen.getByRole("button", { name: /All settings/ }));
    expect(screen.getByTestId("friend-all-rows")).toHaveTextContent("Bench6 spots");
  });

  it("puts section titles with a glyph on Who is in, Players you want and Changes, and the destructive choice under its own title", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("heading", { name: "Who is in" })).toBeInTheDocument();
    expect(within(screen.getByTestId("friend-draft-list")).getByRole("heading", { name: "Players you want" })).toBeInTheDocument();
    expect(within(screen.getByTestId("friend-changes")).getByRole("heading", { name: "Changes" })).toBeInTheDocument();
    const end = screen.getByTestId("lobby-end");
    expect(within(end).getByRole("heading", { name: "Delete league" })).toBeInTheDocument();
    expect(within(end).getByRole("button", { name: "Delete league" })).toBeInTheDocument();
  });
});

describe("a lobby before the start", () => {
  it("shows the host the settings, who is in, the draft rule, Edit settings and Start as the main button", async () => {
    // Nothing chosen: the server sends no draft rule at all (the answer is what it always was) and the card reads that as the automatic draft.
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_AS_HOST, rules: LOBBY_RULES }));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-settings-summary")).toHaveTextContent("12 teams, 48-hour weeks, PPR");
    expect(screen.getByText("Blitz Bros")).toBeInTheDocument();
    expect(screen.getByTestId("friend-draft-list")).toHaveTextContent("Players you want");
    expect(screen.getByTestId("friend-draft-list")).toHaveTextContent("The computer goes for these first");
    expect(screen.getByTestId("friend-draft-list")).not.toHaveTextContent(/by itself|random/);
    expect(screen.queryByTestId("friend-draft-rule")).toBeNull(); // said once, in the draft list card
    // The draft has its own card: the choice in words, with Change for the commissioner. The settings summary no longer lists the draft order.
    expect(screen.getByTestId("draft-card-headline")).toHaveTextContent("Automatic draft");
    expect(within(screen.getByTestId("draft-card")).getByRole("button", { name: "Change" })).toBeInTheDocument();
    expect(screen.getByTestId("friend-rules")).not.toHaveTextContent("Draft order");
    expect(screen.getByRole("button", { name: "Edit settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose players" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start the league" })).toBeEnabled();
    expect(screen.getByTestId("friend-changes")).toHaveTextContent("The commissioner changed Scoring");
    expect(screen.getByTestId("friend-settings-summary")).toHaveTextContent("48-hour weeks");
  });

  it("Start the league is the one main button, in the floating footer (commissioner only), with the AI note; Invite is a pill", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_AS_HOST, can_start: false, seats_filled: 1 }));
    const { unmount } = render(<SimLobbyDetail code="K7QX2M" />);
    const start = await screen.findByRole("button", { name: "Start the league" });
    expect(start).toBeDisabled();
    expect(start.className).toContain("btn-primary");
    expect(start.closest("[data-floating-footer]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Share link" }).className).toContain("action-pill");
    unmount();
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    const live = await screen.findByRole("button", { name: "Start the league" });
    expect(live).toBeEnabled();
    expect(live.closest("[data-floating-footer]")).toHaveTextContent("AI teams fill any open spots");
    // Start comes before the changes and the draft list; Delete league stays last.
    const order = (name: string) => screen.getByRole("button", { name }).compareDocumentPosition(screen.getByTestId("friend-changes"));
    expect(order("Start the league") & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const all = screen.getAllByRole("button").map((b) => b.textContent);
    expect(all[all.length - 1]).toBe("Delete league");
  });

  it("says commissioner, once, and keeps the seats card to one short line", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    render(<SimLobbyDetail code="K7QX2M" />);
    await screen.findByTestId("friend-settings-summary");
    expect(screen.getByText("Commissioner")).toBeInTheDocument();
    expect(screen.queryByText("Host")).toBeNull();
    expect(screen.queryByText(/commissioner$/i, { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByTestId("lobby-status-note").textContent?.length ?? 99).toBeLessThan(60);
    expect(screen.getByTestId("lobby-status-note").textContent).not.toMatch(/draft/i);
  });

  it("shows the newest 3 changes and the rest behind Show all, with no line above the first", async () => {
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...FRIEND_CHANGES[0], seq: n, summary: `The commissioner changed Bench to ${n}.` }));
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_AS_MEMBER, changes: many }));
    render(<SimLobbyDetail code="K7QX2M" />);
    const list = await screen.findByTestId("friend-changes");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("Bench to 5");
    expect((within(list).getAllByRole("listitem")[0] as HTMLElement).style.borderTop).toBe("");
    fireEvent.click(within(list).getByRole("button", { name: "Show all 5" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
  });

  it("opens All settings from a row with a chevron button", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    const toggle = await screen.findByRole("button", { name: /All settings/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a member the settings and changes but no host controls", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    await screen.findByTestId("friend-settings-summary");
    expect(screen.queryByRole("button", { name: "Edit settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start the league" })).toBeNull();
    expect(screen.getByRole("button", { name: "Choose players" })).toBeInTheDocument();
    expect(screen.getByTestId("draft-card")).toBeInTheDocument();  // everyone sees the draft card, without the Change button
    expect(within(screen.getByTestId("draft-card")).queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.getByTestId("friend-changes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave league" })).toBeInTheDocument();
  });

  it("shows someone with the code the settings before they join, and no change list or draft list", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_VISITOR));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-settings-summary")).toHaveTextContent("12 teams, 48-hour weeks, PPR");
    expect(screen.queryByTestId("friend-changes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose players" })).toBeNull();
    expect(screen.getByRole("button", { name: "Join league" })).toBeEnabled();
    // They came to join: the join card is first, and passing the code on waits until they are in.
    expect(screen.queryByRole("button", { name: "Share link" })).toBeNull();
    expect(screen.getByRole("button", { name: "Join league" }).compareDocumentPosition(screen.getByText("Who is in")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the change list's local time under each line", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    const list = await screen.findByTestId("friend-changes");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(list.textContent).toMatch(/\d{1,2}:\d{2}\s?[AP]M/);
  });

  it("with the server flag off the lobby is exactly today's lobby", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_AS_HOST, settings: undefined, shared: undefined, changes: undefined, league_id: undefined, season_weeks: undefined }));
    render(<SimLobbyDetail code="K7QX2M" />);
    await screen.findByTestId("lobby-code");
    expect(screen.queryByTestId("friend-settings-summary")).toBeNull();
    expect(screen.queryByTestId("friend-draft-rule")).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose players" })).toBeNull();
    expect(screen.getByText("48h: a 17 week season runs about 34 days.")).toBeInTheDocument();
  });
});

describe("the host edits the settings", () => {
  async function openEditor() {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    return screen.findByTestId("friend-settings-editor");
  }

  it("saves only what changed and shows the new lobby", async () => {
    await openEditor();
    fireEvent.click(pill("Bench", "8"));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [{ field: "bench", label: "Bench", from_text: "6 bench spots", to_text: "8 bench spots" }], lobby: { ...LOBBY_AS_HOST, settings: { ...LOBBY_AS_HOST.settings, headline: "12 teams, 48-hour weeks, PPR, 8 bench" } } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalledWith("K7QX2M", { settings: { bench: 8 } }));
    expect(await screen.findByText("12 teams, 48-hour weeks, PPR, 8 bench")).toBeInTheDocument();
    expect(screen.queryByTestId("friend-settings-editor")).toBeNull();
  });

  it("will not save until something changes", async () => {
    await openEditor();
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();
  });

  it("says teams below members in the server's words and keeps the editor open", async () => {
    await openEditor();
    fireEvent.click(pill("Teams", "8"));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: false, reason: "teams_below_members", message: "3 people are already in, so the league needs at least 3 teams." });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("3 people are already in, so the league needs at least 3 teams.")).toBeInTheDocument();
    expect(screen.getByTestId("friend-settings-editor")).toBeInTheDocument();
  });

  it.each([
    ["busy", /same moment/],
    ["lobby_started", /already started/],
    ["not_host", /Only the commissioner/],
  ])("%s is answered in plain words and the lobby is read again", async (reason, text) => {
    await openEditor();
    fireEvent.click(pill("Bench", "8"));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: false, reason });
    const before = apiMock.getSimLobby.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    await waitFor(() => expect(apiMock.getSimLobby.mock.calls.length).toBeGreaterThan(before));
    expect(screen.queryByTestId("friend-settings-editor")).toBeNull();
  });

  it("shows a refused setting at its control", async () => {
    await openEditor();
    fireEvent.click(pill("Bench", "8"));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: false, reason: "setting_not_available", message: "That is not a league setting you can choose.", fields: ["bench"] });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("That is not a league setting you can choose.")).toBeInTheDocument();
  });
});

describe("the draft list", () => {
  it("loads your saved list with names, saves an added player and shows the public pool", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    apiMock.getSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", pids: ["p2"], locked: false });
    apiMock.getSimPoolPlayers.mockImplementation(async (p: { ids?: string[] }) => (p.ids ? { ok: true, reason: "", players: [PLAYERS[1]], total: 1, page: 1, page_size: 60 } : { ok: true, reason: "", players: PLAYERS, total: 2, page: 1, page_size: 20 }));
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose players" }));
    expect(await screen.findByText("1. Bo Runner")).toBeInTheDocument();
    expect(apiMock.getSimPoolPlayers).toHaveBeenCalledWith(expect.objectContaining({ ids: ["p2"], scoring: "ppr" }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(await screen.findByRole("button", { name: "Add Ada Receiver" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(apiMock.putSimLobbyDraftQueue).toHaveBeenLastCalledWith("K7QX2M", ["p2", "p1"]);
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("says when the list cannot be loaded and tries again", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_MEMBER));
    apiMock.getSimLobbyDraftQueue.mockRejectedValueOnce(new Error("offline"));
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose players" }));
    expect(await screen.findByText("Could not load players. Try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Your list is empty.")).toBeInTheDocument();
    expect(screen.queryByText(/0 of \d+ on your list/)).toBeNull();
  });
});

describe("start and the draft", () => {
  it("asks first, then starts and shows the draft running (no draft room, no save of your own)", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    apiMock.startSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_DRAFTING));
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(apiMock.startSimLobby).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Start now? The computer drafts every team right away. New people can only join a team you open later.");
    fireEvent.click(screen.getByRole("button", { name: "Start the league" }));
    expect(await screen.findByTestId("friend-drafting")).toHaveTextContent("The draft is running");
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Start the league" })).toBeNull();
  });

  it("shows the Pro upsell when the host's free season is gone", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    apiMock.startSimLobby.mockResolvedValue({ ok: false, reason: "premium_required", upsell: { title: "Go Pro to host", body: "Hosting more leagues needs Pro." }, lobby: LOBBY_AS_HOST });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(await screen.findByText("Go Pro to host")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See Pro" })).toHaveAttribute("href", "/premium");
    expect(screen.getByText("Creating a league needs Pro. Joining is free.")).toBeInTheDocument();
  });

  it("answers not_enough_members and lobby_started in plain words", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_AS_HOST));
    apiMock.startSimLobby.mockResolvedValueOnce({ ok: false, reason: "not_enough_members", lobby: LOBBY_AS_HOST });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(await screen.findByText(/needs at least 2 teams/)).toBeInTheDocument();
  });

  it("while drafting it reads again by itself on a timer and stops when the page is hidden", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_DRAFTING));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-drafting")).toBeInTheDocument();
    const first = apiMock.getSimLobby.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(apiMock.getSimLobby.mock.calls.length).toBeGreaterThan(first);
    const second = apiMock.getSimLobby.mock.calls.length;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(apiMock.getSimLobby.mock.calls.length).toBe(second);
  });

  it("shows the draft card right under the title and hides the invite card and the start line", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_DRAFTING));
    render(<SimLobbyDetail code="K7QX2M" />);
    const card = await screen.findByTestId("friend-drafting");
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("lobby-code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Share link" })).toBeNull();
    expect(screen.queryByText(/when the host starts/i)).toBeNull();
    expect(screen.queryByTestId("lobby-status-note")).toBeNull();
  });

  it("opens the shared league in the league pages as soon as it is playing", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_PLAYING));
    render(<SimLobbyDetail code="K7QX2M" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/sim-leagues/${ID}`));
    expect(screen.getByText("Opening your league")).toBeInTheDocument();
  });

  it("a person who left sees a plain sentence, not an empty page", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_DRAFTING, is_member: false, left: true, league_id: null }));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByText("You left this league")).toBeInTheDocument();
  });

  it("a person who left an ended league reads their season in review, read only, and is told the season is over", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_DRAFTING, is_member: false, left: true, league_id: null, league_status: "complete", result_league_id: ID }));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByText(/The season is over\. You can still read/)).toBeInTheDocument();
    expect(screen.queryByText(/AI GM/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Your season in review" }));
    expect(push).toHaveBeenCalledWith(`/sim-leagues/${ID}/season`);
  });

  it("a lobby started the old way still opens each member's own draft through enter", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_OWN_COPY, is_host: false }));
    apiMock.enterSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_OWN_COPY, is_host: false, game_id: "g-9" }));
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/gm-game?game=g-9"));
    expect(screen.queryByTestId("friend-drafting")).toBeNull();
  });

  it("a failed read is an error with Try again, never an empty state", async () => {
    apiMock.getSimLobby.mockRejectedValue(new Error("offline"));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});

describe("the lobby list", () => {
  it("opens a started shared league instead of its lobby", async () => {
    apiMock.listSimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [LOBBY_PLAYING, { ...LOBBY_AS_HOST, code: "AAAAAA", name: "Waiting Room" }] });
    render(<SimLobbyHub />);
    fireEvent.click(await screen.findByRole("button", { name: /Sunday Scaries/ }));
    expect(push).toHaveBeenLastCalledWith(`/sim-leagues/${ID}`);
    fireEvent.click(screen.getByRole("button", { name: /Waiting Room/ }));
    expect(push).toHaveBeenLastCalledWith("/sim-lobby/AAAAAA");
  });
});

describe("the shared league in the league pages", () => {
  it("shows the draft running with no sign-up wording", async () => {
    apiMock.getLeagueHome.mockResolvedValue(LEAGUE_HOME_DRAFTING);
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("friend-drafting")).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/Sign-up|Starts in|ranked|Ranked/);
    expect(screen.getByTestId("friend-host")).toHaveTextContent("You are the commissioner");
    expect(screen.getByTestId("friend-changes")).toBeInTheDocument();
  });

  it("reads the week and pace from the response and shows no rank, grade, leaderboard or ranked wording", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ...LEAGUE_HOME_PLAYING, result: { ready: true, rank_before: 1 } });
    render(<SimLeagueDetail id={ID} />);
    const chips = await screen.findByTestId("day-chips");
    expect(chips).toHaveTextContent("Week 3 of 17");
    expect(chips).toHaveTextContent("48-hour weeks, standard");
    expect((await screen.findByTestId("tonight-card"))).toHaveTextContent("Week 3");
    expect(screen.getByTestId("last-night")).toHaveTextContent("Last week: won 118.6 to 101.2");
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/night|Tonight|Day \d|rank points|Ranked|leaderboard|season grade|sign-up/i);
    expect(screen.getByTestId("friend-host")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review lineup" })).toHaveAttribute("href", `/sim-leagues/${ID}/lineup`);
    expect(screen.getByRole("link", { name: "Find players" })).toBeInTheDocument();
    expect(apiMock.getLeagueRank).not.toHaveBeenCalled();
  });

  it("uses the league's own length: a 14 week, 72 hour league says so", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ...LEAGUE_HOME_PLAYING, league: { ...LEAGUE_HOME_PLAYING.league, day: 5, season_days: 14, cadence_hours: 72, week_label: "Slow" } });
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("day-chips")).toHaveTextContent("Week 5 of 14");
    expect(screen.getByTestId("day-chips")).toHaveTextContent("72-hour weeks, slow");
  });

  it("asks before leaving, says an AI GM takes over, and leaves through the lobby", async () => {
    apiMock.getLeagueHome.mockResolvedValue(LEAGUE_HOME_PLAYING);
    apiMock.listMySimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [LOBBY_PLAYING] });
    apiMock.leaveSimLobby.mockResolvedValue({ ok: true, reason: "" });
    render(<SimLeagueDetail id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave league" }));
    expect(screen.getAllByText(/An AI GM takes over your team and you cannot take it back/).length).toBeGreaterThan(0);
    expect(apiMock.leaveSimLobby).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(apiMock.leaveSimLobby).toHaveBeenCalledWith("K7QX2M"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-leagues"));
    expect(apiMock.leaveLeague).not.toHaveBeenCalled();
  });

  it("says so when the lobby cannot be found to leave from", async () => {
    apiMock.getLeagueHome.mockResolvedValue(LEAGUE_HOME_PLAYING);
    apiMock.listMySimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [] });
    render(<SimLeagueDetail id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave league" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect((await screen.findAllByText("Could not leave the league. Try again.")).length).toBeGreaterThan(0);
    expect(replace).not.toHaveBeenCalled();
  });

  it("a finished friend league shows no rank result and says it never changes your rank", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ...LEAGUE_HOME_PLAYING, league: { ...LEAGUE_HOME_PLAYING.league, status: "complete", phase: "complete", champion: "Blitz Bros", champion_team_id: "t2" }, result: { ready: true } });
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("final-card")).toHaveTextContent("A friend league never changes your rank.");
    expect(screen.getByRole("link", { name: "My leagues" })).toHaveAttribute("href", "/sim-leagues");
    expect(document.body.textContent).not.toMatch(/rank points|Ranked leagues/);
  });

  it("a stranger gets the same not found as for an id that does not exist", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ok: false, reason: "league_not_found" });
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("We could not find that league.")).toBeInTheDocument();
  });

  it("lists a friend league by week with a Friends line, not a ranked one", async () => {
    apiMock.listMyLeagues.mockResolvedValue({
      ok: true, reason: "",
      leagues: [{ ...LEAGUE_HOME_DRAFTING.league, status: "playing", day: 2, is_member: true }, { ...LEAGUE_HOME_DRAFTING.league, id: "b", name: "Draft Night", status: "open", is_member: true }],
    });
    apiMock.listOpenLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [] });
    render(<SimLeaguesHome />);
    expect(await screen.findByText(/Friends, Week 3 of 17/)).toBeInTheDocument();
    expect(screen.getByText(/Friends, Drafting/)).toBeInTheDocument();
  });
});

describe("the fixtures", () => {
  it("are what the screens above were built from", () => {
    expect(FRIEND_EXTRAS.kind).toBe("friends");
    expect(LEAGUE_HOME_PLAYING.league.kind).toBe("friends");
  });
});
