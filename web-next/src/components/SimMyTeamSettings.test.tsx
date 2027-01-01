import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ sendLeagueCommand: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimMyTeamSettings, SimUntouchableToggle } from "./SimMyTeamSettings";

const ON = { on: true, by_commissioner: false };
const SETTINGS = { ai_cover: ON, ai_trades: ON, best_lineup: ON, ai_running: false };

beforeEach(() => apiMock.sendLeagueCommand.mockReset());

describe("My team settings card", () => {
  it("flips at once, sends only the changed key and reloads", async () => {
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true });
    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={SETTINGS} closed={false} onChanged={onChanged} onFail={vi.fn()} />);
    expect(screen.getByTestId("my-team-settings-summary")).toHaveTextContent("AI covers for you and can trade");
    fireEvent.click(screen.getByRole("switch", { name: "AI can trade my players while I'm away" }));
    expect(screen.getByTestId("my-team-settings-summary")).toHaveTextContent("AI covers for you, no trades");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const body = apiMock.sendLeagueCommand.mock.calls[0][1];
    expect(body).toMatchObject({ kind: "my_settings", ai_trades: false, expected_week: 3 });
    expect(body).not.toHaveProperty("ai_cover");
  });

  it("rolls back and says why when the league refuses", async () => {
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: false, reason: "season_over", message: "The season is over, so these settings can no longer change." });
    const onFail = vi.fn();
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={SETTINGS} closed={false} onChanged={vi.fn()} onFail={onFail} />);
    fireEvent.click(screen.getByRole("switch", { name: "Fix my lineup before games" }));
    await waitFor(() => expect(onFail).toHaveBeenCalledWith("The season is over, so these settings can no longer change."));
    expect(screen.getByRole("switch", { name: "Fix my lineup before games" })).toBeChecked();
  });

  it("shows trades disabled with a reason when cover is off", () => {
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={{ ...SETTINGS, ai_cover: { on: false, by_commissioner: true } }} closed={false} onChanged={vi.fn()} onFail={vi.fn()} />);
    expect(screen.getByRole("switch", { name: "AI runs my team when I'm away" })).toBeDisabled();
    expect(screen.getByText("The Commissioner turned this off for the whole league.")).toBeInTheDocument();
  });
});

describe("Autosub row", () => {
  it("is absent when the league sent no autosub key", () => {
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={SETTINGS} closed={false} onChanged={vi.fn()} onFail={vi.fn()} />);
    expect(screen.queryByRole("switch", { name: "Autosub when a starter does not play" })).toBeNull();
  });

  it("flips and sends only autosub", async () => {
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true });
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={{ ...SETTINGS, autosub: ON }} closed={false} onChanged={vi.fn().mockResolvedValue(undefined)} onFail={vi.fn()} />);
    expect(screen.getByTestId("my-team-settings-summary")).toHaveTextContent("subs on");
    fireEvent.click(screen.getByRole("switch", { name: "Autosub when a starter does not play" }));
    expect(screen.getByTestId("my-team-settings-summary")).toHaveTextContent("subs off");
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalled());
    const body = apiMock.sendLeagueCommand.mock.calls[0][1];
    expect(body).toMatchObject({ kind: "my_settings", autosub: false, expected_week: 3 });
    expect(body).not.toHaveProperty("ai_cover");
  });

  it("is disabled with the Commissioner wording when the league turned it off", () => {
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={{ ...SETTINGS, autosub: { on: false, by_commissioner: true } }} closed={false} onChanged={vi.fn()} onFail={vi.fn()} />);
    expect(screen.getByRole("switch", { name: "Autosub when a starter does not play" })).toBeDisabled();
    expect(screen.getByText("The Commissioner turned this off for the whole league.")).toBeInTheDocument();
  });
});

describe("Untouchable", () => {
  it("shows how many players are marked", () => {
    render(<SimMyTeamSettings aiTrades id="L1" week={3} settings={{ ...SETTINGS, untouchable: ["a", "b", "c"] }} closed={false} onChanged={vi.fn()} onFail={vi.fn()} />);
    expect(screen.getByTestId("untouchable-line")).toHaveTextContent("3 untouchable players");
  });

  it("marks a player from the sheet with the untouchable command", async () => {
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true });
    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(<SimUntouchableToggle id="L1" week={3} player={{ id: "p1", name: "Josh Allen" }} on={false} onChanged={onChanged} onFail={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark Untouchable: Josh Allen" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(true));
    expect(apiMock.sendLeagueCommand.mock.calls[0][1]).toMatchObject({ kind: "untouchable", player: "p1", on: true, expected_week: 3 });
  });

  it("rolls back and says why when the league refuses", async () => {
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: false, reason: "not_your_player", message: "You can only mark players on your own roster." });
    const onFail = vi.fn();
    render(<SimUntouchableToggle id="L1" week={3} player={{ id: "p1", name: "Josh Allen" }} on={false} onChanged={vi.fn()} onFail={onFail} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark Untouchable: Josh Allen" }));
    await waitFor(() => expect(onFail).toHaveBeenCalledWith("You can only mark players on your own roster."));
    expect(screen.getByRole("button", { name: "Mark Untouchable: Josh Allen" })).toBeInTheDocument();
  });
});
