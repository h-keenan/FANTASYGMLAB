import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { day } from "@/lib/simLeagueFixtures";
import { MUTED_BLOCK, reactionsBlock } from "@/lib/simReactionsFixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const apiMock = vi.hoisted(() => ({
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  getLeagueHome: vi.fn(),
  getLeagueRank: vi.fn(),
  sendLeagueReaction: vi.fn(),
  setLeagueReactionsMuted: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueDetail } from "./SimLeaguesContent";

const ID = "11111111-1111-4111-8111-111111111111";
const withPerson = (reactions?: ReturnType<typeof reactionsBlock>) =>
  day({ tonight: { kind: "game", opponent: { team_id: "8", name: "Redwood Badgers", is_person: true }, home: true }, ...(reactions ? { reactions } : {}) });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

describe("quick reactions on the league day", () => {
  it("draws nothing when the server sends no reactions", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson());
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    expect(screen.queryByRole("button", { name: "React" })).toBeNull();
    expect(screen.queryByTestId("reactions-before")).toBeNull();
  });

  it("shows the last game's reactions both ways, and one quiet control per game", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson(reactionsBlock()));
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    const after = within(await screen.findByTestId("reactions-after"));
    expect(after.getByText("Pike Street Owls: Nice win")).toBeInTheDocument();
    expect(after.getByText("You: Good game")).toBeInTheDocument();
    expect(after.getByRole("button", { name: "Change reaction" })).toBeInTheDocument(); // one was sent already
    expect(screen.getAllByRole("button", { name: "React" })).toHaveLength(1);
  });

  it("sends once on a double tap, draws the answer and closes", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson(reactionsBlock()));
    let release: (v: unknown) => void = () => {};
    apiMock.sendLeagueReaction.mockReturnValue(new Promise((r) => { release = r; }));
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    fireEvent.click(within(await screen.findByTestId("reactions-before")).getByRole("button", { name: "React" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getAllByRole("button", { name: /Good luck|Let's go/ })).toHaveLength(2);
    expect(sheet.queryByRole("button", { name: "Nice win" })).toBeNull(); // not for before the game
    const chip = sheet.getByRole("button", { name: "Good luck" });
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(apiMock.sendLeagueReaction).toHaveBeenCalledTimes(1);
    expect(apiMock.sendLeagueReaction).toHaveBeenCalledWith(ID, 9, "good_luck");
    const answer = reactionsBlock({}, [{ mine: { id: "good_luck", text: "Good luck" } }]);
    release({ ok: true, reason: "", reactions: answer });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(screen.getByTestId("reactions-before")).getByText("You: Good luck")).toBeInTheDocument();
  });

  it("says Try again when the send fails and keeps the sheet open", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson(reactionsBlock()));
    apiMock.sendLeagueReaction.mockRejectedValue(new Error("boom"));
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    fireEvent.click(within(await screen.findByTestId("reactions-before")).getByRole("button", { name: "React" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Let's go" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Try again/);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("takes a reaction back from the sheet", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson(reactionsBlock()));
    apiMock.sendLeagueReaction.mockResolvedValue({ ok: true, reason: "", reactions: reactionsBlock({}, [{}, { mine: null }]) });
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    fireEvent.click(within(await screen.findByTestId("reactions-after")).getByRole("button", { name: "Change reaction" }));
    fireEvent.click(await screen.findByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(apiMock.sendLeagueReaction).toHaveBeenCalledWith(ID, 8, null));
    await waitFor(() => expect(within(screen.getByTestId("reactions-after")).queryByText("You: Good game")).toBeNull());
  });

  it("a muted person sees one quiet line and can turn reactions back on", async () => {
    apiMock.getLeagueHome.mockResolvedValue(withPerson(MUTED_BLOCK));
    apiMock.setLeagueReactionsMuted.mockResolvedValue({ ok: true, reason: "", muted: false });
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    expect(await screen.findByText("Reactions are hidden for you.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "React" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show reactions" }));
    await waitFor(() => expect(apiMock.setLeagueReactionsMuted).toHaveBeenCalledWith(false));
    await waitFor(() => expect(apiMock.getLeagueHome).toHaveBeenCalledTimes(2));
  });

  it("draws no control against an AI GM", async () => {
    const block = reactionsBlock({}, [{ can_react: false, choices: undefined }]);
    apiMock.getLeagueHome.mockResolvedValue(day({ reactions: block }));
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    expect(screen.queryByTestId("reactions-before")).toBeNull();
  });
});
