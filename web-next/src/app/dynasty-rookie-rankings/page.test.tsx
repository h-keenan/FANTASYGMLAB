import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchBoard = vi.fn();
let inSeason = true;

vi.mock("@/lib/seo/publicValues", () => ({ fetchBoard: (...args: unknown[]) => fetchBoard(...args), formatUpdated: () => "" }));
vi.mock("@/lib/seasonalLanding", () => ({
  ROOKIE_RANKINGS_PATH: "/dynasty-rookie-rankings",
  seasonMoment: () => ({ season: 2026 }),
  rookieContentInSeason: () => inSeason,
}));

import DynastyRookieRankingsPage, { generateMetadata } from "./page";

describe("dynasty rookie rankings route", () => {
  beforeEach(() => {
    fetchBoard.mockReset();
    inSeason = true;
  });

  it("an API failure in season throws, so a wrong page is never rendered, marked noindex or cached", async () => {
    fetchBoard.mockRejectedValue(new Error("boom"));
    await expect(DynastyRookieRankingsPage()).rejects.toThrow("boom");
    await expect(generateMetadata()).rejects.toThrow("boom");
  });

  it("out of season it renders the notice without calling the API", async () => {
    inSeason = false;
    await expect(DynastyRookieRankingsPage()).resolves.toBeTruthy();
    expect(fetchBoard).not.toHaveBeenCalled();
    const meta = await generateMetadata();
    expect(meta.robots).toEqual({ index: false, follow: true });
  });
});
