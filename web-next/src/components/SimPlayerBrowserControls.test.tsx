import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({ getSimGamePlayers: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { getSimGamePlayers: mocked.getSimGamePlayers } }));

import { SimPlayerBrowser } from "./SimGamePlayers";

const positions = [{ label: "QB", value: "QB" as const }, { label: "WR", value: "WR" as const }];

describe("Players list controls", () => {
  beforeEach(() => {
    mocked.getSimGamePlayers.mockReset();
    mocked.getSimGamePlayers.mockResolvedValue({ items: [], total: 0 });
  });

  it("is one search row with no Filters button when there is nothing but position and sort, and position is the one control", async () => {
    render(<SimPlayerBrowser gameId="g1" positions={positions} showStatusFilter={false} onOpen={() => {}} />);
    const row = screen.getByTestId("sim-players-controls");
    expect(within(row).getByRole("textbox", { name: "Search players or NFL teams" })).toHaveAttribute("placeholder", "Search players");
    expect(within(row).queryByRole("button", { name: /Filters/ })).toBeNull();
    expect(within(row).getByRole("tablist", { name: "Position filter" })).toBeInTheDocument();
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalled());
  });

  it("picks a position from the one control and a sort from the count line, asking the server once each", async () => {
    render(<SimPlayerBrowser gameId="g1" positions={positions} showStatusFilter={false} onOpen={() => {}} />);
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("tab", { name: "WR" }));
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenLastCalledWith("g1", expect.stringContaining("pos=WR"), expect.anything()));
    mocked.getSimGamePlayers.mockResolvedValue({ items: [{ id: "p1", name: "Wes Wide", pos: "WR", team: "MIA" }], total: 1 });
    fireEvent.click(screen.getByRole("tab", { name: "QB" }));
    fireEvent.click(screen.getByRole("tab", { name: "WR" }));
    const sort = await screen.findByRole("combobox", { name: "Sort players" });
    fireEvent.change(sort, { target: { value: "overall" } });
    await waitFor(() => expect(mocked.getSimGamePlayers.mock.calls.at(-1)?.[1]).toContain("sort=overall"));
  });

  it("the Show group is the only thing in the sheet, and a fixed status (waivers) has no Filters button", async () => {
    const { unmount } = render(<SimPlayerBrowser gameId="g1" positions={positions} onOpen={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.queryByRole("radio", { name: "WR" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Grade" })).toBeNull();
    expect(screen.getAllByRole("radio").length).toBeGreaterThan(0);
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalled());
    unmount();
    render(<SimPlayerBrowser gameId="g1" positions={positions} fixedStatus="available" onOpen={() => {}} />);
    expect(screen.queryByRole("button", { name: /Filters/ })).toBeNull();
  });
});
