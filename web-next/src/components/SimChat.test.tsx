import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage, ChatReadResponse } from "@/lib/simChat";

const apiMock = vi.hoisted(() => ({
  getLeagueChat: vi.fn(),
  getLeagueHome: vi.fn(),
  sendLeagueChat: vi.fn(),
  markLeagueChatRead: vi.fn(),
  chatMessageAction: vi.fn(),
  muteLeagueChat: vi.fn(),
  setLeagueChatOff: vi.fn(),
  setAllChatsOff: vi.fn(),
  getChatTerms: vi.fn(),
  acceptChatTerms: vi.fn(),
  getChatBlocks: vi.fn(),
  unblockChat: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
const gateMock = vi.hoisted(() => ({ require: vi.fn() }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gateMock.require }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { SimChatEntry, SimLeagueChat } from "./SimChat";

const ID = "11111111-1111-4111-8111-111111111111";
const at = (min: number) => new Date(Date.UTC(2027, 0, 5, 23, 0) + min * 60000).toISOString();
const m = (id: number, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, deleted: false, text: `hello ${id}`, at: at(id), you: false, from: { team_id: "t2", team_name: "Harbor Foxes" }, ...over });
const read = (messages: ChatMessage[], over: Partial<ChatReadResponse> = {}): ChatReadResponse => ({
  ok: true, reason: "", messages, gone: [], recent: [], unread: 0, unread_more: false, has_more: false, next_before: null,
  latest: messages.at(-1)?.id ?? 0, can_send: true, muted: false, off: false, max_chars: 300, ...over,
});
const home = (host = false, status = "playing") => ({ ok: true, reason: "", league: { name: "Sunday Crew", status }, friend: { is_host: host } });
let hasFocus = true;
const setActive = (visible: boolean, focus: boolean) => {
  Object.defineProperty(document, "visibilityState", { value: visible ? "visible" : "hidden", configurable: true });
  hasFocus = focus;
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event(focus ? "focus" : "blur"));
};
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const find = async <T,>(look: () => T): Promise<T> => { for (let i = 0; i < 30; i++) { try { return look(); } catch { await flush(); } } return look(); };
const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  vi.clearAllMocks();
  gateMock.require.mockImplementation(async (action: () => unknown) => ({ ran: true, value: await action() }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  hasFocus = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => hasFocus);
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getLeagueHome.mockResolvedValue(home());
  apiMock.markLeagueChatRead.mockResolvedValue({ ok: true });
  Element.prototype.scrollTo = vi.fn() as never;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function open(first: ChatReadResponse, host = false) {
  apiMock.getLeagueHome.mockResolvedValue(home(host));
  apiMock.getLeagueChat.mockResolvedValueOnce(first);
  render(<SimLeagueChat id={ID} />);
  await flush();
  await flush();
}
const polls = () => apiMock.getLeagueChat.mock.calls.filter((c) => c[1]?.since !== undefined);

describe("the league card", () => {
  it("renders nothing and asks nothing when the league answer has no chat field (flag off)", () => {
    const { container } = render(<SimChatEntry leagueId={ID} chat={undefined} />);
    expect(container).toBeEmptyDOMElement();
    expect(apiMock.getLeagueChat).not.toHaveBeenCalled();
  });
  it("renders nothing when chat is not available for this league", () => {
    const { container } = render(<SimChatEntry leagueId={ID} chat={{ available: false }} />);
    expect(container).toBeEmptyDOMElement();
    expect(apiMock.getLeagueChat).not.toHaveBeenCalled();
  });
  it("shows the newest message in one line and the unread badge, with one light read", async () => {
    apiMock.getLeagueChat.mockResolvedValue(read([m(5, { text: "Anyone want a running back?" })], { unread: 3 }));
    render(<SimChatEntry leagueId={ID} chat={{ available: true }} />);
    await flush();
    const card = screen.getByTestId("chat-entry");
    expect(card).toHaveTextContent("League chat");
    expect(card).toHaveTextContent("Harbor Foxes: Anyone want a running back?");
    expect(card).toHaveTextContent("3");
    expect(card).toHaveAttribute("href", `/sim-leagues/${ID}/chat`);
    expect(apiMock.getLeagueChat).toHaveBeenCalledTimes(1);
    expect(apiMock.getLeagueChat).toHaveBeenCalledWith(ID, { limit: 1 });
  });
  it("says 99+ above 99", async () => {
    apiMock.getLeagueChat.mockResolvedValue(read([m(5)], { unread: 99, unread_more: true }));
    render(<SimChatEntry leagueId={ID} chat={{ available: true }} />);
    await flush();
    expect(screen.getByTestId("chat-entry")).toHaveTextContent("99+");
  });
  it("hides itself when the feature answers 404", async () => {
    apiMock.getLeagueChat.mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    const { container } = render(<SimChatEntry leagueId={ID} chat={{ available: true }} />);
    await flush();
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the chat page", () => {
  it("shows the empty state", async () => {
    await open(read([]));
    expect(screen.getByTestId("chat-empty")).toHaveTextContent("No messages yet. Say hi.");
  });
  it("shows messages oldest to newest with day separator, name once per run, and your own on the right", async () => {
    await open(read([m(1), m(2), m(3, { you: true, from: { team_id: "t1", team_name: "Lakeside" } })]));
    const rows = screen.getAllByTestId("chat-message");
    expect(rows).toHaveLength(3);
    expect(screen.getAllByText("Harbor Foxes")).toHaveLength(1);
    expect(rows[2]).toHaveAttribute("data-mine", "true");
    expect(screen.getAllByRole("separator")).toHaveLength(1);
  });
  it("shows the first load failure with Try again", async () => {
    apiMock.getLeagueChat.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(read([m(1)]));
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    fireEvent.click(await find(() => screen.getByRole("button", { name: "Try again" })));
    await flush();
    await flush();
    expect(screen.getAllByTestId("chat-message")).toHaveLength(1);
  });
  it("shows the rules and the birth month and year (no tick box), one button, then the chat", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_needed", terms: { version: "2027-01", points: ["Be kind.", "You must be at least 13 years old to chat."] } });
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-01", points: ["Be kind."], age: { status: "needed", min_age: 13, fields: ["birth_month", "birth_year"] } });
    apiMock.acceptChatTerms.mockResolvedValue({ ok: true });
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1)]));
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    const sheet = await find(() => screen.getByTestId("chat-terms-sheet"));
    await flush();
    expect(sheet).toHaveTextContent("Be kind.");
    expect(sheet).toHaveTextContent("When were you born?");
    expect(sheet).toHaveTextContent("We only keep whether you're 13 or older, never your birthday.");
    expect(sheet).not.toHaveTextContent("I'm at least 13");
    expect(within(sheet).queryByRole("checkbox")).toBeNull();
    const agree = within(sheet).getByRole("button", { name: "Agree and chat" });
    expect(agree).toBeDisabled();
    fireEvent.change(within(sheet).getByTestId("birth-month"), { target: { value: "5" } });
    fireEvent.change(within(sheet).getByTestId("birth-year"), { target: { value: "2000" } });
    fireEvent.click(agree);
    await flush();
    await flush();
    expect(apiMock.acceptChatTerms).toHaveBeenCalledWith("2027-01", { birth_month: 5, birth_year: 2000 });
    expect(await find(() => screen.getAllByTestId("chat-message"))).toHaveLength(1);
  });
  it("asks for the birth month and year when the server does not say (older server)", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_needed", terms: { version: "2027-01", points: ["Be kind."] } });
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-01", points: ["Be kind."] });
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    const sheet = await find(() => screen.getByTestId("chat-terms-sheet"));
    await flush();
    expect(within(sheet).getByTestId("birth-month")).toBeInTheDocument();
  });
  it("asks for no date when the account already has its answer", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_needed", terms: { version: "2027-01", points: ["Be kind."] } });
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-01", points: ["Be kind."], age: { status: "ok", fields: [] } });
    apiMock.acceptChatTerms.mockResolvedValue({ ok: true });
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1)]));
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    const sheet = await find(() => screen.getByTestId("chat-terms-sheet"));
    await flush();
    expect(within(sheet).queryByTestId("birth-month")).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Agree and chat" }));
    await flush();
    await flush();
    expect(apiMock.acceptChatTerms).toHaveBeenCalledWith("2027-01", null);
  });
  it("shows an impossible date's plain message and keeps the fields", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_needed", terms: { version: "2027-01", points: ["Be kind."] } });
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-01", points: ["Be kind."], age: { status: "needed" } });
    apiMock.acceptChatTerms.mockRejectedValue(Object.assign(new Error("Enter a real birth month and year."), { status: 422 }));
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    const sheet = await find(() => screen.getByTestId("chat-terms-sheet"));
    await flush();
    fireEvent.change(within(sheet).getByTestId("birth-month"), { target: { value: "2" } });
    fireEvent.change(within(sheet).getByTestId("birth-year"), { target: { value: "2026" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Agree and chat" }));
    await flush();
    await flush();
    expect(sheet).toHaveTextContent("Enter a real birth month and year.");
    expect(within(sheet).getByTestId("birth-month")).toBeInTheDocument();
  });
  it("under 13 from the accept answer: the calm message, no inputs, no way to try another date", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_needed", terms: { version: "2027-01", points: ["Be kind."] } });
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-01", points: ["Be kind."], age: { status: "needed" } });
    apiMock.acceptChatTerms.mockResolvedValue({ ok: false, reason: "under_13", message: "Thanks for telling us. Not open for your account." });
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    const sheet = await find(() => screen.getByTestId("chat-terms-sheet"));
    await flush();
    fireEvent.change(within(sheet).getByTestId("birth-month"), { target: { value: "5" } });
    fireEvent.change(within(sheet).getByTestId("birth-year"), { target: { value: "2020" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Agree and chat" }));
    await flush();
    await flush();
    expect(within(sheet).getByTestId("chat-under-13")).toBeInTheDocument();
    expect(within(sheet).queryByTestId("birth-month")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Agree and chat" })).toBeNull();
  });
  it("under 13 from a read: a calm page with the server's message and no box", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "under_13", message: "Thanks for telling us. Not open for your account." });
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    expect(screen.getByText("Chat is not open for this account")).toBeInTheDocument();
    expect(screen.getByText("Thanks for telling us. Not open for your account.")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-input")).toBeNull();
  });
  it("uses the changed-terms heading when the terms changed", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_changed", terms: { version: "2027-02", points: ["New rule."] } });
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    expect(await find(() => screen.getByTestId("chat-terms-sheet"))).toHaveTextContent("The chat rules changed");
  });
  it("says so when you are no longer a member", async () => {
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "league_not_found" });
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    expect(await find(() => screen.getByText("This chat is not open to you"))).toBeInTheDocument();
  });
  it("is calm when chat is off and turns on again", async () => {
    await open(read([], { off: true }));
    expect(screen.getByText("Chat is off")).toBeInTheDocument();
    apiMock.setLeagueChatOff.mockResolvedValue({ ok: true });
    apiMock.getLeagueChat.mockResolvedValueOnce(read([], { off: false }));
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1)]));
    fireEvent.click(screen.getByTestId("chat-turn-on"));
    await flush();
    await flush();
    await flush();
    expect(apiMock.setLeagueChatOff).toHaveBeenCalledWith(ID, false);
    expect(screen.queryByText("Chat is off")).toBeNull();
  });
  it("replaces the box when muted", async () => {
    await open(read([m(1)], { muted: true, can_send: false }));
    expect(screen.getByTestId("chat-muted")).toHaveTextContent("You can't send messages here right now.");
    expect(screen.queryByTestId("chat-input")).toBeNull();
  });
  it("says a finished league is still readable", async () => {
    apiMock.getLeagueHome.mockResolvedValue(home(false, "complete"));
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1)]));
    render(<SimLeagueChat id={ID} />);
    await flush();
    await flush();
    expect(screen.getByTestId("chat-finished")).toBeInTheDocument();
    expect(screen.getByTestId("chat-input")).toBeInTheDocument();
  });
});

describe("polling", () => {
  it("polls since the newest id about every 5 seconds, merges messages and recent by id, drops gone, takes a late lower id", async () => {
    await open(read([m(10), m(12)]));
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(13)], { unchanged: false, recent: [m(11), m(12), m(13)], gone: [10], latest: 13 }));
    await tick(5000);
    expect(apiMock.getLeagueChat).toHaveBeenLastCalledWith(ID, { since: 12 });
    const ids = screen.getAllByTestId("chat-message").map((n) => n.getAttribute("data-mid"));
    expect(ids).toEqual(["11", "12", "13"]);
  });
  it("slows to 15 seconds and then 30 when nothing happens", async () => {
    await open(read([m(1)]));
    apiMock.getLeagueChat.mockResolvedValue(read([], { unchanged: true, recent: [m(1)], latest: 1 }));
    for (let i = 0; i < 6; i++) await tick(5000);
    const n6 = polls().length;
    expect(n6).toBe(6);
    await tick(5000);
    expect(polls().length).toBe(n6);
    await tick(10000);
    expect(polls().length).toBe(n6 + 1);
  });
  it("never starts a second read while one is out", async () => {
    await open(read([m(1)]));
    let release: (v: ChatReadResponse) => void = () => undefined;
    apiMock.getLeagueChat.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    await tick(5000);
    expect(polls().length).toBe(1);
    await tick(60000);
    expect(polls().length).toBe(1);
    await act(async () => { release(read([], { unchanged: true, recent: [m(1)], latest: 1 })); });
    apiMock.getLeagueChat.mockResolvedValue(read([], { unchanged: true, recent: [m(1)], latest: 1 }));
    await tick(5000);
    expect(polls().length).toBe(2);
  });
  it("stops in the background and reads once at once on return", async () => {
    await open(read([m(1)]));
    apiMock.getLeagueChat.mockResolvedValue(read([], { unchanged: true, recent: [m(1)], latest: 1 }));
    act(() => setActive(false, false));
    await tick(120000);
    expect(polls().length).toBe(0);
    act(() => setActive(true, true));
    await flush();
    expect(polls().length).toBe(1);
  });
  it("stops while the window has no focus", async () => {
    await open(read([m(1)]));
    apiMock.getLeagueChat.mockResolvedValue(read([], { unchanged: true, recent: [m(1)], latest: 1 }));
    act(() => setActive(true, false));
    await tick(60000);
    expect(polls().length).toBe(0);
  });
  it("keeps the messages and says so quietly after a few failed polls", async () => {
    await open(read([m(1)]));
    apiMock.getLeagueChat.mockRejectedValue(new Error("offline"));
    await tick(5000);
    await tick(5000);
    expect(screen.queryByText("Can't refresh right now. Showing what we have.")).toBeNull();
    await tick(5000);
    expect(screen.getByText("Can't refresh right now. Showing what we have.")).toBeInTheDocument();
    expect(screen.getAllByTestId("chat-message")).toHaveLength(1);
  });
  it("announces new messages once, politely, and says nothing for an empty poll", async () => {
    await open(read([m(1)]));
    const two = m(2, { text: "Anyone?" });
    apiMock.getLeagueChat.mockResolvedValueOnce(read([two], { recent: [m(1), two], latest: 2 }));
    await tick(5000);
    const live = screen.getByTestId("chat-live");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("New message from Harbor Foxes: Anyone?");
    apiMock.getLeagueChat.mockResolvedValue(read([], { unchanged: true, recent: [m(1), two], latest: 2 }));
    await flush();
    await tick(5000);
    expect(polls().length).toBe(2);
    expect(live).toHaveTextContent("New message from Harbor Foxes: Anyone?");
  });
  it("marks read only what is on screen, and only while the page is in front", async () => {
    await open(read([m(1), m(2)]));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    await flush();
    expect(apiMock.markLeagueChatRead).toHaveBeenCalledWith(ID, 2);
  });
});

describe("sending", () => {
  const type = (text: string) => fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
  it("shows the message at once as sending, then as sent in place", async () => {
    await open(read([m(1)]));
    let finish: (v: unknown) => void = () => undefined;
    apiMock.sendLeagueChat.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    type("Owls by 10");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    expect(screen.getByTestId("chat-pending")).toHaveTextContent("Owls by 10");
    expect(screen.getByTestId("chat-pending")).toHaveTextContent("Sending");
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
    await act(async () => { finish({ ok: true, reason: "", message: m(9, { you: true, text: "Owls by 10", from: { team_id: "t1", team_name: "Lakeside" } }) }); });
    expect(screen.queryByTestId("chat-pending")).toBeNull();
    expect(screen.getAllByTestId("chat-message")).toHaveLength(2);
  });
  it("sends on Return and keeps Shift+Return as a new line", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockResolvedValue({ ok: true, reason: "", message: m(9, { you: true }) });
    type("hi");
    fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter", shiftKey: true });
    expect(apiMock.sendLeagueChat).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter" });
    await flush();
    expect(apiMock.sendLeagueChat).toHaveBeenCalledTimes(1);
  });
  it("a double tap sends one message (the box is emptied at once)", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockImplementation(() => new Promise(() => undefined));
    type("once");
    fireEvent.click(screen.getByTestId("chat-send"));
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    expect(apiMock.sendLeagueChat).toHaveBeenCalledTimes(1);
  });
  it("a network failure stays with Not sent, and Try again uses the same command id", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockRejectedValueOnce(new Error("offline"));
    type("hello there");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    const pending = screen.getByTestId("chat-pending");
    expect(pending).toHaveTextContent("Not sent");
    const first = apiMock.sendLeagueChat.mock.calls[0]![2];
    apiMock.sendLeagueChat.mockResolvedValueOnce({ ok: true, reason: "", message: m(9, { you: true, text: "hello there" }), duplicate: true });
    fireEvent.click(within(pending).getByRole("button", { name: "Try again" }));
    await flush();
    await flush();
    expect(apiMock.sendLeagueChat).toHaveBeenCalledTimes(2);
    expect(apiMock.sendLeagueChat.mock.calls[1]![2]).toBe(first);
    expect(screen.queryByTestId("chat-pending")).toBeNull();
  });
  it("a refused text goes back into the box with the server's reason under it", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockResolvedValueOnce({ ok: false, reason: "no_links", message: "Links can't be sent in chat." });
    type("see example.com");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("see example.com");
    expect(screen.getByTestId("chat-reason")).toHaveTextContent("Links can't be sent in chat.");
    expect(screen.queryByTestId("chat-pending")).toBeNull();
  });
  it("shows a rate limit calmly (a status, not an alert)", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockResolvedValueOnce({ ok: false, reason: "slow_down", message: "Slow down a little." });
    type("fast");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    expect(screen.getByTestId("chat-reason")).toHaveAttribute("role", "status");
  });
  it("shows the character count only near the limit", async () => {
    await open(read([m(1)]));
    type("short");
    expect(screen.queryByTestId("chat-count")).toBeNull();
    type("a".repeat(250));
    expect(screen.getByTestId("chat-count")).toHaveTextContent("250 / 300");
  });
});

describe("message actions", () => {
  const menuOf = (row: HTMLElement) => within(row).getByRole("button", { name: /Message options/ });
  it("reports a message: reasons, then it leaves at once", async () => {
    await open(read([m(1), m(2, { text: "rude" })]));
    apiMock.chatMessageAction.mockResolvedValue({ ok: true });
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[1]!));
    fireEvent.click(await find(() => screen.getByRole("menuitem", { name: "Report message" })));
    const sheet = await find(() => screen.getByTestId("chat-report-sheet"));
    fireEvent.click(within(sheet).getByTestId("chat-report-spam"));
    await flush();
    await flush();
    expect(apiMock.chatMessageAction).toHaveBeenCalledWith(ID, 2, "report", "spam");
    expect(screen.getAllByTestId("chat-message")).toHaveLength(1);
  });
  it("blocks with the note and a confirm step, and every message of that person leaves at once", async () => {
    await open(read([m(1), m(2), m(3, { from: { team_id: "t3", team_name: "Owls" } })]));
    apiMock.chatMessageAction.mockResolvedValue({ ok: true });
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    fireEvent.click(await find(() => screen.getByRole("menuitem", { name: "Block" })));
    const sheet = await find(() => screen.getByTestId("chat-block-sheet"));
    expect(sheet).toHaveTextContent("You won't see each other's messages in any league.");
    expect(apiMock.chatMessageAction).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByTestId("chat-block-confirm"));
    await flush();
    await flush();
    expect(apiMock.chatMessageAction).toHaveBeenCalledWith(ID, 1, "block");
    expect(screen.getAllByTestId("chat-message")).toHaveLength(1);
  });
  it("cancel on the block sheet blocks nothing", async () => {
    await open(read([m(1)]));
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    fireEvent.click(await find(() => screen.getByRole("menuitem", { name: "Block" })));
    fireEvent.click(await find(() => screen.getByTestId("chat-block-cancel")));
    await flush();
    expect(apiMock.chatMessageAction).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("chat-message")).toHaveLength(1);
  });
  it("offers View profile only with a public id", async () => {
    await open(read([m(1), m(2, { from: { team_id: "t3", team_name: "Owls", public_id: "pub1" } })]));
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    expect(screen.queryByRole("menuitem", { name: "View profile" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[1]!));
    expect(await find(() => screen.getByRole("menuitem", { name: "View profile" }))).toHaveAttribute("href", "/sim-leagues/profile/pub1");
  });
  it("opens who they are from a tap on their name or crest, with their profile first", async () => {
    await open(read([m(1, { from: { team_id: "t3", team_name: "Owls", public_id: "pub1" } })]));
    for (const id of ["chat-who", "chat-face"]) {
      fireEvent.click(screen.getByTestId(id));
      const sheet = await find(() => screen.getByTestId("chat-person-sheet"));
      expect(within(sheet).getAllByTestId(/^chat-action-(profile|block|report|delete)$/).map((b) => b.dataset.testid)).toEqual(["chat-action-profile", "chat-action-block"]);
      fireEvent.click(within(sheet).getByTestId("chat-action-cancel"));
      await flush();
    }
  });
  it("gives your own message only Delete", async () => {
    await open(read([m(1, { you: true })]));
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    const items = await find(() => screen.getAllByRole("menuitem"));
    expect(items.map((i) => i.textContent)).toEqual(["Delete message"]);
  });
  it("gives the commissioner Delete message and Mute, and Let them chat again after muting", async () => {
    await open(read([m(1)]), true);
    apiMock.muteLeagueChat.mockResolvedValue({ ok: true });
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    expect(await find(() => screen.getByRole("menuitem", { name: "Delete message" }))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Mute in chat" }));
    await flush();
    await flush();
    expect(apiMock.muteLeagueChat).toHaveBeenCalledWith(ID, "t2", true);
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    const items = (await find(() => screen.getAllByRole("menuitem"))).map((i) => i.textContent);
    expect(items).toContain("Let them chat again");
    expect(items).not.toContain("Mute in chat");
  });
  it("a member who is not the commissioner has no Delete or Mute on others", async () => {
    await open(read([m(1)]), false);
    fireEvent.click(menuOf(screen.getAllByTestId("chat-message")[0]!));
    const items = (await find(() => screen.getAllByRole("menuitem"))).map((i) => i.textContent);
    expect(items).toEqual(["Report message", "Block"]);
  });
});

describe("page menu", () => {
  it("lists the four choices and turns chat off in this league", async () => {
    await open(read([m(1)]));
    apiMock.setLeagueChatOff.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Chat menu" }));
    const items = (await find(() => screen.getAllByRole("menuitem"))).map((i) => i.textContent);
    expect(items).toEqual(["Turn off chat in this league", "Turn off all chats", "Blocked people", "Chat rules"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Turn off chat in this league" }));
    await flush();
    await flush();
    expect(apiMock.setLeagueChatOff).toHaveBeenCalledWith(ID, true);
    expect(screen.getByText("Chat is off")).toBeInTheDocument();
  });
  it("lists blocked people with Unblock", async () => {
    await open(read([m(1)]));
    apiMock.getChatBlocks.mockResolvedValue({ ok: true, blocks: [{ id: 7, name: "Copper Ridge Bison", username: "bisonbeth" }] });
    apiMock.unblockChat.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Chat menu" }));
    fireEvent.click(await find(() => screen.getByRole("menuitem", { name: "Blocked people" })));
    const sheet = await find(() => screen.getByTestId("chat-blocked-sheet"));
    await flush();
    expect(sheet).toHaveTextContent("Copper Ridge Bison");
    expect(sheet).toHaveTextContent("@bisonbeth");
    fireEvent.click(within(sheet).getByRole("button", { name: "Unblock Copper Ridge Bison" }));
    await flush();
    await flush();
    expect(apiMock.unblockChat).toHaveBeenCalledWith(7);
    expect(sheet).toHaveTextContent("You have not blocked anyone.");
  });
  it("shows the chat rules from the server", async () => {
    await open(read([m(1)]));
    apiMock.getChatTerms.mockResolvedValue({ ok: true, points: ["Be kind."] });
    fireEvent.click(screen.getByRole("button", { name: "Chat menu" }));
    fireEvent.click(await find(() => screen.getByRole("menuitem", { name: "Chat rules" })));
    await flush();
    await flush();
    expect(await find(() => screen.getByTestId("chat-rules-sheet"))).toHaveTextContent("Be kind.");
  });
});

describe("older messages", () => {
  it("loads older ones from the cursor and puts them above", async () => {
    await open(read([m(10), m(11)], { has_more: true, next_before: 10 }));
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(8), m(9)], { has_more: false, next_before: null }));
    fireEvent.click(screen.getByTestId("chat-older"));
    await flush();
    await flush();
    expect(apiMock.getLeagueChat).toHaveBeenLastCalledWith(ID, { before: 10 });
    expect(screen.getAllByTestId("chat-message").map((n) => n.getAttribute("data-mid"))).toEqual(["8", "9", "10", "11"]);
    expect(screen.queryByTestId("chat-older")).toBeNull();
  });
});

describe("hold a message (touch) and the commissioner's mute switch", () => {
  const hold = async (el: HTMLElement, ms = 450) => {
    fireEvent.pointerDown(el, { pointerType: "touch", clientX: 10, clientY: 10 });
    await tick(ms);
  };
  it("holding a bubble for about 400 ms opens the actions sheet with the name, the actions and the block sentence", async () => {
    await open(read([m(1, { from: { team_id: "t2", team_name: "Harbor Foxes", username: "foxden", public_id: "pub1" } })]));
    await hold(screen.getByTestId("chat-bubble"));
    const sheet = await find(() => screen.getByTestId("chat-action-sheet"));
    expect(sheet).toHaveTextContent("Harbor Foxes");
    expect(sheet).toHaveTextContent("@foxden");
    expect(within(sheet).getByTestId("chat-action-report")).toHaveTextContent("Report message");
    expect(within(sheet).getByTestId("chat-action-block")).toHaveTextContent("Block @foxden");
    expect(within(sheet).getByTestId("chat-action-profile")).toBeInTheDocument();
    expect(sheet).toHaveTextContent("You won't see each other's messages in any league.");
    expect(within(sheet).getByTestId("chat-action-cancel")).toHaveTextContent("Cancel");
  });
  it("a shorter press, a move (scroll) or a mouse does not open it", async () => {
    await open(read([m(1)]));
    const bubble = screen.getByTestId("chat-bubble");
    fireEvent.pointerDown(bubble, { pointerType: "touch", clientX: 10, clientY: 10 });
    await tick(200);
    fireEvent.pointerUp(bubble);
    await tick(400);
    fireEvent.pointerDown(bubble, { pointerType: "touch", clientX: 10, clientY: 10 });
    fireEvent.pointerMove(bubble, { pointerType: "touch", clientX: 10, clientY: 40 });
    await tick(500);
    fireEvent.pointerDown(bubble, { pointerType: "mouse", clientX: 10, clientY: 10 });
    await tick(500);
    expect(screen.queryByTestId("chat-action-sheet")).toBeNull();
  });
  it("Report from the sheet opens the reasons, and the touch menu button stays in the page for a screen reader", async () => {
    await open(read([m(1)]));
    expect(screen.getByRole("button", { name: /Message options/ })).toBeInTheDocument();
    await hold(screen.getByTestId("chat-bubble"));
    fireEvent.click(await find(() => screen.getByTestId("chat-action-report")));
    await find(() => screen.getByTestId("chat-report-sheet"));
  });
  const optionsOf = async (index: number) => {
    fireEvent.click(within(screen.getAllByTestId("chat-message")[index]!).getByRole("button", { name: /Message options/ }));
    return (await find(() => screen.getAllByRole("menuitem"))).map((i) => i.textContent);
  };
  it("the commissioner sees Mute, not Let them chat again, for a team that is not muted (the server lists the muted ones)", async () => {
    await open(read([m(1), m(2, { from: { team_id: "t3", team_name: "Owls" } })], { muted_teams: ["t3"] }), true);
    const items = await optionsOf(0);
    expect(items).toContain("Mute in chat");
    expect(items).not.toContain("Let them chat again");
  });
  it("the commissioner sees Let them chat again, not Mute, for a team the server lists as muted", async () => {
    await open(read([m(1), m(2, { from: { team_id: "t3", team_name: "Owls" } })], { muted_teams: ["t3"] }), true);
    const items = await optionsOf(1);
    expect(items).toContain("Let them chat again");
    expect(items).not.toContain("Mute in chat");
  });
});

describe("what was typed is never lost", () => {
  const type = (text: string) => fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
  it("a changed-terms answer to a send puts the text back in the box", async () => {
    await open(read([m(1)]));
    apiMock.getChatTerms.mockResolvedValue({ ok: true, version: "2027-02", points: ["Be kind."], age: { status: "ok", min_age: 13, fields: [] } });
    apiMock.sendLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_changed" });
    apiMock.getLeagueChat.mockResolvedValueOnce({ ok: false, reason: "terms_changed", terms: { version: "2027-02", points: ["Be kind."] } });
    type("my plan for tonight");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    apiMock.acceptChatTerms.mockResolvedValue({ ok: true });
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1)]));
    fireEvent.click(await find(() => screen.getByTestId("chat-agree")));
    await flush();
    await flush();
    expect((await find(() => screen.getByTestId("chat-input") as HTMLTextAreaElement)).value).toBe("my plan for tonight");
  });
  it("a Not sent message survives a reload of the chat", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockRejectedValueOnce(new Error("offline"));
    type("still here");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    apiMock.getLeagueChat.mockResolvedValueOnce(read([m(1), m(2)]));
    await tick(30000);
    await flush();
    expect(screen.getByTestId("chat-pending")).toHaveTextContent("still here");
    expect(screen.getByTestId("chat-pending")).toHaveTextContent("Not sent");
  });
});

describe("the username step before sending", () => {
  const type = (text: string) => fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
  it("asks with the label Save and chat, and sends once a name is saved", async () => {
    await open(read([m(1)]));
    apiMock.sendLeagueChat.mockResolvedValue({ ok: true, reason: "", message: m(9, { you: true }) });
    type("hello");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    expect(gateMock.require).toHaveBeenCalledWith(expect.any(Function), "Save and chat");
    expect(apiMock.sendLeagueChat).toHaveBeenCalledTimes(1);
  });
  it("closing the popup sends nothing and the typed text is back in the box", async () => {
    await open(read([m(1)]));
    gateMock.require.mockResolvedValue({ ran: false });
    type("a long thought I do not want to retype");
    fireEvent.click(screen.getByTestId("chat-send"));
    await flush();
    await flush();
    expect(apiMock.sendLeagueChat).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chat-pending")).toBeNull();
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("a long thought I do not want to retype");
  });
});

describe("the failed-refresh strip", () => {
  it("Try again reads at once instead of waiting for the next slow poll", async () => {
    await open(read([m(1)]));
    apiMock.getLeagueChat.mockRejectedValue(new Error("down"));
    await tick(5000);
    await tick(5000);
    await tick(5000);
    const before = polls().length;
    apiMock.getLeagueChat.mockResolvedValue(read([m(1), m(2)]));
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await flush();
    expect(polls().length).toBe(before + 1);
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });
});
