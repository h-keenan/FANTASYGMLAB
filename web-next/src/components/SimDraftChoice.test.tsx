import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  types: [{ id: "auto", text: "Automatic" }, { id: "live", text: "Live" }],
  default_type: "auto",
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
  it("starts on the automatic draft and sends only its type", () => {
    let body: unknown = null;
    render(<Harness onBody={(b) => (body = b)} />);
    expect(body).toEqual({ draft: { type: "auto" } });
    expect(screen.queryByText("Time per pick")).toBeNull();
  });

  it("a live draft asks for a time and the seconds a pick, and sends them", () => {
    const seen: { draft: { type: string; seconds?: number } }[] = [];
    render(<Harness onBody={(b) => seen.push(b as (typeof seen)[number])} />);
    fireEvent.click(screen.getByRole("tab", { name: "Live draft" }));
    expect(screen.getByText("Time per pick")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("tab", { name: "60" })[0]);
    const last = seen[seen.length - 1];
    expect(last.draft.type).toBe("live");
    expect(last.draft.seconds).toBe(60);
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
