import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SavedLeaguesSection } from "./SavedLeaguesSection";

const mocks = vi.hoisted(() => ({
  rows: [] as Array<{ league_id: string; league_name: string | null }>,
  readError: null as { message: string } | null,
  remove: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: mocks.readError ? null : mocks.rows, error: mocks.readError }) }) }),
  },
}));
vi.mock("@/lib/api", () => ({ api: { removeSavedLeague: (id: string) => mocks.remove(id), restoreSavedLeague: (id: string) => mocks.restore(id) } }));

describe("SavedLeaguesSection", () => {
  beforeEach(() => {
    mocks.rows = [
      { league_id: "1", league_name: "Alpha" },
      { league_id: "2", league_name: "Beta" },
    ];
    mocks.readError = null;
    mocks.remove.mockReset().mockResolvedValue({ ok: true, reason: "" });
  });

  it("shows a retry instead of vanishing when the read fails, then lists the leagues", async () => {
    mocks.readError = { message: "down" };
    render(<SavedLeaguesSection />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    mocks.readError = null;
    fireEvent.click(retry);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });

  it("renders nothing when there are no saved leagues", async () => {
    mocks.rows = [];
    const { container } = render(<SavedLeaguesSection />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("asks for confirmation, then removes through the API", async () => {
    render(<SavedLeaguesSection />);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Not your league? Remove" })[0]);
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    await waitFor(() => expect(screen.queryByText("Alpha")).not.toBeInTheDocument());
    expect(mocks.remove).toHaveBeenCalledWith("1");
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("keeps the league and shows an error when the API refuses", async () => {
    mocks.remove.mockResolvedValue({ ok: false, reason: "not_available" });
    render(<SavedLeaguesSection />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Not your league? Remove" }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });
});

describe("SavedLeaguesSection archived leagues", () => {
  it("lists an archived league as Archived with Restore, on any plan, and restores it", async () => {
    mocks.rows = [{ league_id: "9", league_name: "Stinkus", archived_at: "2026-12-01T00:00:00Z" } as never];
    mocks.restore.mockReset().mockResolvedValue({ ok: true, reason: "" });
    render(<SavedLeaguesSection />);
    expect(await screen.findByText("Stinkus")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not your league? Remove" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore Stinkus" }));
    await waitFor(() => expect(screen.queryByText("Archived")).not.toBeInTheDocument());
    expect(mocks.restore).toHaveBeenCalledWith("9");
  });
});
