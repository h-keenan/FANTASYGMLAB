import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const getLeagueHome = vi.fn();
vi.mock("@/lib/api", () => ({
  api: { getDaily: () => Promise.reject(new Error("off")), getGauntlet: () => Promise.reject(new Error("off")), getLeagueHome: (id: string) => getLeagueHome(id) },
}));

import { simMenuDestinations } from "@/lib/simMenuRows";
import { placeMenuGroup, type Place } from "@/lib/headerPlace";
import { resetSimSwitchesForTests, useSimSwitches } from "@/lib/useSimSwitches";

const league = { kind: "simLeague", id: "abc" } as Place;

beforeEach(() => {
  resetSimSwitchesForTests();
  getLeagueHome.mockReset();
});

it("asks for the league's chat again on the next visit when the first read failed", async () => {
  getLeagueHome.mockRejectedValueOnce(new Error("offline"));
  const first = renderHook(() => useSimSwitches(league));
  await waitFor(() => expect(getLeagueHome).toHaveBeenCalledTimes(1));
  await Promise.resolve();
  expect(first.result.current.chat).toBe(false);
  first.unmount();

  getLeagueHome.mockResolvedValue({ ok: true, chat: { available: true } });
  const second = renderHook(() => useSimSwitches(league));
  await waitFor(() => expect(second.result.current.chat).toBe(true));
});

it("never mentions Ranked in a menu row, since Ranked may be off", () => {
  const place = { kind: "simHome" } as Place;
  const rows = simMenuDestinations(place, placeMenuGroup(place)?.items ?? []);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(`${row.label} ${row.subtitle}`).not.toMatch(/ranked/i);
});
