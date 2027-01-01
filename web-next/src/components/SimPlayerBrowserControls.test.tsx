import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("is one row: search and one Filters button, no pill row and no sort or status selects", async () => {
    render(<SimPlayerBrowser gameId="g1" positions={positions} onOpen={() => {}} />);
    const row = screen.getByTestId("sim-players-controls");
    expect(row.querySelector('input[type="search"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Filters, none active" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("tab", { name: "WR" })).toBeNull();
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalled());
  });

  it("applies position and sort from the sheet, shows them on the button, and asks the server once", async () => {
    render(<SimPlayerBrowser gameId="g1" positions={positions} onOpen={() => {}} />);
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.click(screen.getByRole("radio", { name: "WR" }));
    fireEvent.click(screen.getByRole("radio", { name: "Grade" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Filters, 2 active" })).toBeInTheDocument());
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenLastCalledWith("g1", expect.stringContaining("pos=WR"), expect.anything()));
    expect(mocked.getSimGamePlayers.mock.calls.at(-1)?.[1]).toContain("sort=overall");
  });

  it("a fixed status (waivers) has no Show group in the sheet", async () => {
    render(<SimPlayerBrowser gameId="g1" positions={positions} fixedStatus="available" onOpen={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    expect(screen.queryByRole("radio", { name: "Free agents" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Grade" })).toBeInTheDocument();
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalled());
  });
});
