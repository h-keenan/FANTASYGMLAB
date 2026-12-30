import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({ getSimGamePlayers: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { getSimGamePlayers: mocked.getSimGamePlayers } }));

import { SimDraftHero } from "./SimDraftHero";

const player = (id: string, pos: string) => ({ id, name: `Player ${id}`, pos, team: "KC", adp: 5, owner: { type: "free_agent" } }) as never;
const draft = (picks: { player: { id: string } }[] = []) =>
  ({ status: "in_progress", picks, your_roster: [], on_the_clock: { is_you: false }, total_picks: 24, current_pick: 1 }) as never;

function mount(d = draft(), tick = 0) {
  return render(<SimDraftHero gameId="g" draft={d} teams={12} slots={["QB", "RB"] as never} positions={["QB", "RB"] as never} tick={tick} onOpen={() => undefined} />);
}

function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("SimDraftHero best available", () => {
  beforeEach(() => mocked.getSimGamePlayers.mockReset());

  it("a failed read says so with Retry, and a real empty read still says none left", async () => {
    mocked.getSimGamePlayers.mockImplementation((...args: string[]) => (String(args[1]).startsWith("pos=QB") ? Promise.reject(new Error("down")) : Promise.resolve({ items: [] })));
    mount();
    const failed = await screen.findByRole("button", { name: "Could not load the best QB. Tap to try again" });
    expect(failed).toHaveTextContent("Try again");
    expect(screen.getByLabelText("No RB left")).toHaveTextContent("None left");
  });

  it("Retry reads again and the chip fills in", async () => {
    mocked.getSimGamePlayers.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ items: [player("q1", "QB")] });
    mount(draft(), 0);
    fireEvent.click(await screen.findByRole("button", { name: "Could not load the best QB. Tap to try again" }));
    expect(await screen.findByRole("button", { name: "Best available QB: Player q1" })).toBeTruthy();
  });

  it("a read that lands after the next pick does not put the old answer back", async () => {
    const slow = later<unknown>();
    mocked.getSimGamePlayers.mockReturnValueOnce(slow.promise).mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValue({ items: [player("q2", "QB")] });
    const view = mount(draft(), 0);
    view.rerender(<SimDraftHero gameId="g" draft={draft([{ player: { id: "q1" } }])} teams={12} slots={["QB"] as never} positions={["QB"] as never} tick={0} onOpen={() => undefined} />);
    await act(async () => { slow.resolve({ items: [player("q1", "QB")] }); await slow.promise; });
    expect(screen.queryByRole("button", { name: "Best available QB: Player q1" })).toBeNull();
    await waitFor(() => expect(mocked.getSimGamePlayers).toHaveBeenCalled());
  });
});
