import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetSharedCount } from "@/components/friends/useFriends";
import { resetAccountCaches } from "@/lib/accountCaches";
import { LOBBY_RULES_AS_HOST, LOBBY_RULES_AS_MEMBER } from "@/lib/simFriendCommissionerFixtures";
import { FRIEND_LOBBY_OPTIONS, LOBBY_AS_HOST } from "@/lib/simFriendFixtures";
import type { DraftPlan } from "@/lib/simLeagueDraft";
import type { SimLobby } from "@/lib/simLobby";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

const apiMock = vi.hoisted(() => ({
  getSimLobbyOptions: vi.fn(),
  getSimLobby: vi.fn(),
  createSimLobby: vi.fn(),
  editSimLobbySettings: vi.fn(),
  getLeagueDraftOptions: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  putSimLobbyDraftQueue: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  getFriendsCount: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLobbyCreate, SimLobbyDetail } from "./SimLobbyContent";

const DRAFT_OPTIONS = {
  ok: true, reason: "", types: [{ id: "live", text: "l" }, { id: "auto", text: "a" }], default_type: "live", whens: [{ id: "manual", text: "m" }, { id: "set", text: "s" }],
  default_when: "manual", seconds: [{ id: 60, text: "60" }, { id: 90, text: "90" }], default_seconds: 90,
};
const MANUAL: DraftPlan = { type: "live", text: "Live draft, the commissioner starts it, 90 seconds a pick", seconds: 90, start_at: null, start_text: null, when: "manual", when_text: "Starts when the commissioner starts it.", editable: true };
const SET: DraftPlan = { type: "live", text: "Live draft, Monday, Jan 4 at 9:00 AM ET, 60 seconds a pick", seconds: 60, start_at: "2027-01-04T14:00:00Z", start_text: "Monday, Jan 4 at 9:00 AM ET", when: "set", when_text: "Starts Monday, Jan 4 at 9:00 AM ET.", editable: true };
const AUTO: DraftPlan = { type: "auto", text: "Automatic", seconds: 90, start_at: null, start_text: null, when: null, when_text: null, editable: true };

function withDraft(lobby: SimLobby, draft: DraftPlan, editable = true): SimLobby {
  return { ...lobby, rules: { ...lobby.rules!, draft: { ...draft, editable }, draft_order: { ...lobby.rules!.draft_order, editable } } };
}
const answer = (lobby: SimLobby) => ({ ok: true, reason: "", lobby });

beforeEach(() => {
  vi.clearAllMocks();
  resetSharedCount();
  resetAccountCaches(); // a half-filled form is kept in memory on purpose: no test starts with the one before it
  apiMock.getLeagueDraftOptions.mockResolvedValue(DRAFT_OPTIONS);
  apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
  apiMock.getSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", pids: [], locked: false });
  apiMock.getSimPoolPlayers.mockResolvedValue({ ok: true, reason: "", players: [], total: 0, page: 1, page_size: 20 });
});

describe("the create form's draft", () => {
  it("starts on a live draft that the commissioner starts, with the plain words, and sends the choice IN the create call", async () => {
    apiMock.createSimLobby.mockResolvedValue(answer(LOBBY_AS_HOST));
    render(<SimLobbyCreate />);
    const field = await screen.findByTestId("draft-choice");
    const tabs = within(field).getAllByRole("tab").map((t) => t.textContent);
    expect(tabs.indexOf("Live draft")).toBeLessThan(tabs.indexOf("Automatic draft"));
    expect(within(field).getByRole("tab", { name: "Live draft" })).toHaveAttribute("aria-selected", "true");
    expect(field).toHaveTextContent("Everyone picks their own players in a draft room, one at a time. AI teams fill empty seats.");
    expect(field).not.toHaveTextContent(/from everyone's draft list/);
    expect(within(field).queryByRole("tablist", { name: "Draft day" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/K7QX2M"));
    expect(apiMock.createSimLobby.mock.calls[0][0].draft).toEqual({ type: "live", when: "manual", seconds: 90 });
    expect(apiMock.editSimLobbySettings).not.toHaveBeenCalled();  // no second call whose failure could be swallowed
  });

  it("the draft is its own card: glyph, title, and a summary that follows type, start and seconds", async () => {
    render(<SimLobbyCreate />);
    const card = await screen.findByTestId("lobby-card-draft");
    expect(within(card).getByRole("heading", { name: "Draft" })).toBeInTheDocument();
    expect(within(card).getByTestId("glyph-chip")).toHaveAttribute("aria-hidden", "true");
    expect(card).toHaveTextContent("Live, you start it, 90 seconds a pick");
    expect(within(card).queryByText("Draft", { selector: "span" })).toBeNull();  // no second "Draft" label inside the card that already says it
    fireEvent.click(within(card).getByRole("tab", { name: "At a set time" }));
    expect(card).toHaveTextContent("Live, pick a time, 90 seconds a pick");
    fireEvent.click(within(card).getByRole("tab", { name: "Automatic draft" }));
    expect(card).toHaveTextContent("Automatic, the computer drafts");
  });

  it("an automatic draft is sent in the same call, with the computer's words", async () => {
    apiMock.createSimLobby.mockResolvedValue(answer(LOBBY_AS_HOST));
    render(<SimLobbyCreate />);
    const field = await screen.findByTestId("draft-choice");
    fireEvent.click(within(field).getByRole("tab", { name: "Automatic draft" }));
    expect(field).toHaveTextContent("The computer drafts every team for you in seconds when the league starts.");
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(apiMock.createSimLobby).toHaveBeenCalled());
    expect(apiMock.createSimLobby.mock.calls[0][0].draft).toEqual({ type: "auto" });
  });

  it("'At a set time' needs a time before it sends anything", async () => {
    render(<SimLobbyCreate />);
    const field = await screen.findByTestId("draft-choice");
    fireEvent.click(within(field).getByRole("tab", { name: "At a set time" }));
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByText("Pick a day and time for the draft.")).toBeInTheDocument();
    expect(apiMock.createSimLobby).not.toHaveBeenCalled();
  });

  it("a refused draft choice keeps the form and says why", async () => {
    apiMock.createSimLobby.mockRejectedValue({ status: 422, message: "The draft start time has already passed. Pick a new time." });
    render(<SimLobbyCreate />);
    await screen.findByTestId("draft-choice");
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Keep Me" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByText(/already passed/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Sunday Scaries")).toHaveValue("Keep Me");
    expect(replace).not.toHaveBeenCalled();
  });

  it("an older server with no draft options draws no draft choice and sends none", async () => {
    apiMock.getLeagueDraftOptions.mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    apiMock.createSimLobby.mockResolvedValue(answer(LOBBY_AS_HOST));
    render(<SimLobbyCreate />);
    await screen.findByTestId("friend-settings-line");
    expect(screen.queryByTestId("draft-choice")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(apiMock.createSimLobby).toHaveBeenCalled());
    expect(apiMock.createSimLobby.mock.calls[0][0].draft).toBeUndefined();
  });
});

describe("the waiting room's draft card", () => {
  it("shows the current choice in words, and the commissioner gets Change", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_HOST, MANUAL)));
    render(<SimLobbyDetail code="K7QX2M" />);
    const card = await screen.findByTestId("draft-card");
    expect(card).toHaveTextContent("Live draft");
    expect(screen.getByTestId("rule-row-starts")).toHaveTextContent("StartsWhen the commissioner starts it");
    expect(screen.getByTestId("rule-row-per_pick")).toHaveTextContent("Per pick90 seconds");
    expect(screen.getByTestId("rule-row-type")).toHaveTextContent("TypeLive");
    expect(within(card).getByRole("button", { name: "Change" })).toBeInTheDocument();
    expect(screen.getByTestId("friend-rules")).not.toHaveTextContent(/Draft/);  // the draft lives in its own card, not in the settings summary
  });

  it("everyone else sees the same card without the button", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_MEMBER, SET, false)));
    render(<SimLobbyDetail code="K7QX2M" />);
    const card = await screen.findByTestId("draft-card");
    expect(screen.getByTestId("rule-row-starts")).toHaveTextContent("StartsMonday, Jan 4 at 9:00 AM ET");
    expect(screen.getByTestId("rule-row-per_pick")).toHaveTextContent("Per pick60 seconds");
    expect(within(card).queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("Change opens only the draft controls (not the whole settings editor) and saves the draft in one call", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_HOST, MANUAL)));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [], lobby: withDraft(LOBBY_RULES_AS_HOST, SET) });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(within(await screen.findByTestId("draft-card")).getByRole("button", { name: "Change" }));
    const sheet = await screen.findByTestId("draft-sheet");
    expect(screen.queryByTestId("friend-settings-editor")).toBeNull();
    expect(within(sheet).getByRole("tab", { name: "When I start it" })).toHaveAttribute("aria-selected", "true");
    expect(within(sheet).getByRole("tablist", { name: "Draft order" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Save draft" })).toBeDisabled();  // nothing changed
    fireEvent.click(within(within(sheet).getByRole("tablist", { name: "Time per pick" })).getByRole("tab", { name: "60s" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalledWith("K7QX2M", { draft: { type: "live", when: "manual", seconds: 60 } }));
    await waitFor(() => expect(screen.queryByTestId("draft-sheet")).toBeNull());
  });

  it("switching to the automatic draft sends only its type, and a refusal stays in the sheet in the server's words", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_HOST, SET)));
    apiMock.editSimLobbySettings.mockRejectedValueOnce({ status: 422, message: "The draft start time has already passed. Pick a new time." });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(within(await screen.findByTestId("draft-card")).getByRole("button", { name: "Change" }));
    const sheet = await screen.findByTestId("draft-sheet");
    fireEvent.click(within(sheet).getByRole("tab", { name: "Automatic draft" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalledWith("K7QX2M", { draft: { type: "auto" } }));
    expect(await within(sheet).findByText(/already passed/)).toBeInTheDocument();
    expect(screen.getByTestId("draft-sheet")).toBeInTheDocument();
  });

  it("the start question matches the draft: a live draft moves to the room, an automatic one is drafted at once", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_HOST, MANUAL)));
    const view = render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Your league moves to its draft room");
    expect(screen.getByRole("alert")).not.toHaveTextContent(/by itself/);
    view.unmount();
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_HOST, AUTO)));
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The computer drafts every team right away");
  });

  it("the players list is explained where it lives, for both kinds of draft", async () => {
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_MEMBER, AUTO, false)));
    const view = render(<SimLobbyDetail code="K7QX2M" />);
    const list = await screen.findByTestId("friend-draft-list");
    expect(list).toHaveTextContent("Players you want");
    expect(list).toHaveTextContent("The computer goes for these first, in order.");
    view.unmount();
    apiMock.getSimLobby.mockResolvedValue(answer(withDraft(LOBBY_RULES_AS_MEMBER, MANUAL, false)));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-draft-list")).toHaveTextContent("If you miss a pick or are not there");
  });
});
