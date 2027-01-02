import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ getLeagueDraftOptions: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { FriendDrafting } from "./SimFriendLeagueParts";
import { DraftChoiceField, useDraftOptions } from "./SimDraftChoice";
import { DRAFT_CHOICE_DEFAULT, draftChoiceBody, type DraftChoice, type DraftOptions } from "@/lib/simLeagueDraft";
import { useState } from "react";

const OPTIONS: DraftOptions = {
  ok: true,
  reason: "",
  types: [{ id: "live", text: "Live" }, { id: "auto", text: "Automatic" }],
  default_type: "live",
  whens: [{ id: "manual", text: "When I start it" }, { id: "set", text: "At a set time" }],
  default_when: "manual",
  seconds: [{ id: 60, text: "60" }, { id: 90, text: "90" }],
  default_seconds: 90,
} as DraftOptions;

function Harness({ onBody }: { onBody: (b: unknown) => void }) {
  const [choice, setChoice] = useState<DraftChoice>(DRAFT_CHOICE_DEFAULT);
  onBody(draftChoiceBody(choice));
  return <DraftChoiceField options={OPTIONS} choice={choice} onChange={setChoice} />;
}

function Probe() {
  const options = useDraftOptions();
  return <p>{options ? "choice shown" : "choice hidden"}</p>;
}

describe("the draft choice", () => {
  it("starts on the live draft that the commissioner starts: live is listed first, no day or time is drawn, and the body has no time", () => {
    let body: unknown = null;
    render(<Harness onBody={(b) => (body = b)} />);
    expect(body).toEqual({ draft: { type: "live", when: "manual", seconds: 90 } });
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs.indexOf("Live draft")).toBeLessThan(tabs.indexOf("Automatic draft"));
    expect(screen.getByRole("tab", { name: "Live draft" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Everyone picks their own players in a draft room, one at a time. AI teams fill empty seats.")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "When I start it" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tablist", { name: "Draft day" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Draft hour" })).toBeNull();
    expect(screen.queryByTestId("draft-choice-time")).toBeNull();
  });

  it("'At a set time' draws today's day, hour and minute controls and sends the time", () => {
    const seen: { draft: { type: string; when?: string; seconds?: number; start_at?: string } }[] = [];
    render(<Harness onBody={(b) => seen.push(b as (typeof seen)[number])} />);
    fireEvent.click(screen.getByRole("tab", { name: "At a set time" }));
    expect(screen.getByRole("tablist", { name: "Draft day" })).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "Draft hour" })).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "Draft minute" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("tablist", { name: "Draft day" })).getAllByRole("tab")[1]);
    fireEvent.click(screen.getAllByRole("tab", { name: "60s" })[0]);
    const last = seen[seen.length - 1];
    expect(last.draft.type).toBe("live");
    expect(last.draft.seconds).toBe(60);
    expect(last.draft.when).toBeUndefined();  // a set time keeps the shape every server knows
    expect(last.draft.start_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
  });

  it("the automatic draft sends only its type and says what it does in plain words", () => {
    let body: unknown = null;
    render(<Harness onBody={(b) => (body = b)} />);
    fireEvent.click(screen.getByRole("tab", { name: "Automatic draft" }));
    expect(body).toEqual({ draft: { type: "auto" } });
    expect(screen.getByText("The computer drafts every team for you in seconds when the league starts.")).toBeTruthy();
    expect(screen.queryByText(/from everyone's draft list/)).toBeNull();
    expect(screen.queryByText("Time per pick")).toBeNull();
    expect(screen.queryByRole("tablist", { name: "When it starts" })).toBeNull();
  });

  it("a server that cannot start a draft without a time asks for one instead", () => {
    const old = { ...OPTIONS, whens: undefined, default_when: undefined } as DraftOptions;
    render(<DraftChoiceField options={old} choice={DRAFT_CHOICE_DEFAULT} onChange={() => undefined} />);
    expect(screen.queryByRole("tab", { name: "When I start it" })).toBeNull();
    expect(screen.getByRole("tablist", { name: "Draft day" })).toBeTruthy();
  });

  it("with liveOnly (the draft room) there is no choice between live and automatic", () => {
    render(<DraftChoiceField options={OPTIONS} choice={DRAFT_CHOICE_DEFAULT} onChange={() => undefined} liveOnly />);
    expect(screen.queryByRole("tab", { name: "Automatic draft" })).toBeNull();
    expect(screen.getByRole("tab", { name: "When I start it" })).toBeTruthy();
  });

  it("hides the choice when the options route answers 404", async () => {
    apiMock.getLeagueDraftOptions.mockRejectedValueOnce(Object.assign(new Error("Not found"), { status: 404 }));
    render(<Probe />);
    await waitFor(() => expect(apiMock.getLeagueDraftOptions).toHaveBeenCalled());
    expect(screen.getByText("choice hidden")).toBeTruthy();
  });

  it("shows the choice when the options route answers", async () => {
    apiMock.getLeagueDraftOptions.mockResolvedValueOnce(OPTIONS);
    render(<Probe />);
    await waitFor(() => expect(screen.getByText("choice shown")).toBeTruthy());
  });
});

describe("the drafting card", () => {
  it("links to the room with the draft time when a live draft is scheduled", () => {
    render(<FriendDrafting room={{ href: "/sim-leagues/x/draft", when: "Saturday at 8:00 PM ET" }} />);
    expect(screen.getByTestId("friend-draft-room-link").getAttribute("href")).toBe("/sim-leagues/x/draft");
    expect(screen.getByTestId("friend-draft-when").textContent).toContain("8:00 PM");
  });
  it("is unchanged for an automatic draft", () => {
    render(<FriendDrafting />);
    expect(screen.queryByTestId("friend-draft-room-link")).toBeNull();
  });
});
