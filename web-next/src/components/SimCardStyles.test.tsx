import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { boardEntry } from "@/lib/simLeagueFixtures";
import {
  GAUNTLET_PROFILE,
  MY_PROFILE,
  OTHER_PROFILE,
  STYLES_FAILED,
  STYLES_GAUNTLET_CHAMPION,
  STYLES_LOCKED_REFUSAL,
  STYLES_NOTHING_EARNED,
  STYLES_PRO_ACTIVE,
  STYLES_PRO_LAPSED,
  STYLES_SOME_EARNED,
  STYLES_UNAVAILABLE,
} from "@/lib/simCardStylesFixtures";
import { gauntletSignup } from "@/lib/simGauntletFixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const apiMock = vi.hoisted(() => ({
  getCardStyles: vi.fn(),
  setCardStyle: vi.fn(),
  getLeagueProfile: vi.fn(),
  getLeagueLeaderboard: vi.fn(),
  reportLeagueProfileName: vi.fn(),
  getGauntlet: vi.fn(),
  getGauntletResults: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { CardStylePicker } from "./SimCardStyles";
import { SimGauntletPage } from "./SimGauntlet";
import { SimLeagueLeaderboard, SimLeagueProfile } from "./SimLeagueRanks";

const wrap = (profile: unknown) => ({ ok: true, reason: "", profile });
const tiles = () => screen.getAllByTestId("card-style-tile");
const tile = (id: string) => tiles().find((t) => t.getAttribute("data-style") === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getGauntletResults.mockResolvedValue({ ok: true, reason: "", past: [] });
});

describe("the picker", () => {
  it("shows Looks only, every style, the chosen one marked in words and each locked one with how to earn it", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_SOME_EARNED);
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    const section = await screen.findByTestId("card-style-section");
    expect(within(section).getByText("Card style")).toBeInTheDocument();
    expect(within(section).getByText("Looks only")).toBeInTheDocument();
    expect(tiles()).toHaveLength(9);
    expect(tile("steel")).toHaveAttribute("aria-checked", "true");
    expect(within(tile("steel")).getByTestId("card-style-check")).toBeInTheDocument();
    expect(within(tile("platinum")).getByTestId("card-style-lock")).toBeInTheDocument();
    expect(within(tile("bronze")).queryByTestId("card-style-lock")).toBeNull();
    expect(within(tile("gold_foil")).getByTestId("card-style-pro")).toHaveTextContent("PRO");
    expect(within(tile("platinum")).queryByTestId("card-style-pro")).toBeNull();
    expect(tile("steel")).not.toHaveTextContent("In use");
    expect(tile("platinum")).not.toHaveTextContent(/^Locked|Locked$/);
    expect(tile("platinum").getAttribute("aria-label")).toContain("Locked");
    expect(tile("steel").getAttribute("aria-label")).toContain("In use");
    expect(within(tile("platinum")).getByTestId("card-skin")).toHaveAttribute("data-style", "platinum");
    expect(tiles().map((t) => t.getAttribute("data-style"))).toEqual(["steel", "bronze", "starter", "gold_foil", "daily_champion", "gold_edge", "platinum", "diamond", "gauntlet_champion"]);
    expect(tile("platinum")).toHaveTextContent("Reach Platinum rank");
    expect(tile("gold_foil")).toHaveTextContent("Pro only");
    expect(tile("gauntlet_champion")).toHaveTextContent("Win The Gauntlet");
    expect(tile("platinum")).toHaveAttribute("aria-disabled", "true");
    expect(tile("bronze")).not.toHaveAttribute("aria-disabled");
    expect(document.body.textContent).not.toMatch(/—/);
  });

  it("shows only the plain card as open when nothing is earned", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_NOTHING_EARNED);
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    expect(tiles().filter((t) => t.getAttribute("data-state") !== "locked").map((t) => t.getAttribute("data-style"))).toEqual(["starter"]);
  });

  it("shows Gold foil open with Pro and locked again when Pro lapsed, the card on Steel", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_PRO_ACTIVE);
    const a = render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    expect(tile("gold_foil")).toHaveAttribute("data-state", "chosen");
    a.unmount();
    apiMock.getCardStyles.mockResolvedValue(STYLES_PRO_LAPSED);
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    expect(tile("gold_foil")).toHaveAttribute("data-state", "locked");
    expect(tile("steel")).toHaveAttribute("data-state", "chosen");
  });

  it("asks the server for the style tapped and shows its answer, and a locked tile never calls it", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_SOME_EARNED);
    apiMock.setCardStyle.mockResolvedValue({ ...STYLES_SOME_EARNED, chosen: "bronze", saved: "bronze", styles: STYLES_SOME_EARNED.styles!.map((s) => ({ ...s, state: s.id === "bronze" ? "chosen" : s.id === "steel" ? "unlocked" : s.state })) });
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    fireEvent.click(tile("platinum"));
    fireEvent.click(tile("steel"));
    expect(apiMock.setCardStyle).not.toHaveBeenCalled();
    fireEvent.click(tile("bronze"));
    await waitFor(() => expect(apiMock.setCardStyle).toHaveBeenCalledWith("bronze"));
    await waitFor(() => expect(tile("bronze")).toHaveAttribute("aria-checked", "true"));
    expect(tile("steel")).toHaveAttribute("aria-checked", "false");
  });

  it("says the plain reason when the server refuses, and when the save fails", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_SOME_EARNED);
    apiMock.setCardStyle.mockResolvedValueOnce(STYLES_LOCKED_REFUSAL).mockRejectedValueOnce(new Error("offline"));
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    fireEvent.click(tile("bronze"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Platinum is locked. Reach Platinum rank.");
    fireEvent.click(tile("bronze"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Try again"));
    expect(tile("steel")).toHaveAttribute("aria-checked", "true");
  });

  it("hides the section when card styles are not available and never asks again", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_UNAVAILABLE);
    const { container } = render(<CardStylePicker teamName="Harbor City Anchors" />);
    await waitFor(() => expect(apiMock.getCardStyles).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it("hides the section on a 404 (the feature is off)", async () => {
    apiMock.getCardStyles.mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    const { container } = render(<CardStylePicker teamName="Harbor City Anchors" />);
    await waitFor(() => expect(apiMock.getCardStyles).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it("says a failed read failed, with Try again, and does not show it as nothing earned", async () => {
    apiMock.getCardStyles.mockResolvedValueOnce(STYLES_FAILED).mockResolvedValueOnce(STYLES_SOME_EARNED);
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    expect(await screen.findByText("Could not load card styles. Try again.")).toBeInTheDocument();
    expect(screen.queryAllByTestId("card-style-tile")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await screen.findByTestId("card-style-section");
    expect(tiles()).toHaveLength(9);
  });

  it("says a request that threw failed too", async () => {
    apiMock.getCardStyles.mockRejectedValue(new Error("offline"));
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByTestId("card-style-section")).toBeNull();
  });

  it("shows the Gauntlet style open and chosen for a champion", async () => {
    apiMock.getCardStyles.mockResolvedValue(STYLES_GAUNTLET_CHAMPION);
    render(<CardStylePicker teamName="Harbor City Anchors" />);
    await screen.findByTestId("card-style-section");
    expect(tile("gauntlet_champion")).toHaveAttribute("aria-checked", "true");
    expect(tile("gauntlet_champion")).toHaveTextContent("Gauntlet title");
  });
});

describe("the profile", () => {
  it("wears the style and names it on someone else's profile, with no picker", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap(OTHER_PROFILE));
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    const card = await screen.findByTestId("profile-card");
    expect(card).toHaveAttribute("data-card-style", "steel");
    expect(card).toHaveTextContent("Steel card");
    expect(screen.queryByTestId("card-style-section")).toBeNull();
    expect(apiMock.getCardStyles).not.toHaveBeenCalled();
  });

  it("shows your own picker under your badges", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap(MY_PROFILE));
    apiMock.getCardStyles.mockResolvedValue(STYLES_SOME_EARNED);
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    expect(await screen.findByTestId("card-style-section")).toBeInTheDocument();
    expect(apiMock.getCardStyles).toHaveBeenCalledTimes(1);
  });

  it("wears a style on your card the moment it is saved, and keeps the old one when the save is refused", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap(MY_PROFILE));
    apiMock.getCardStyles.mockResolvedValue(STYLES_SOME_EARNED);
    apiMock.setCardStyle
      .mockResolvedValueOnce(STYLES_LOCKED_REFUSAL)
      .mockResolvedValueOnce({ ...STYLES_SOME_EARNED, chosen: "bronze", saved: "bronze", styles: STYLES_SOME_EARNED.styles!.map((s) => ({ ...s, state: s.id === "bronze" ? "chosen" : s.id === "steel" ? "unlocked" : s.state })) });
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    await screen.findByTestId("card-style-section");
    expect(screen.getByTestId("profile-card")).toHaveAttribute("data-card-style", "steel");
    fireEvent.click(tile("bronze"));
    await screen.findByRole("alert");
    expect(screen.getByTestId("profile-card")).toHaveAttribute("data-card-style", "steel");
    fireEvent.click(tile("bronze"));
    await waitFor(() => expect(screen.getByTestId("profile-card")).toHaveAttribute("data-card-style", "bronze"));
    expect(screen.getByTestId("profile-card")).toHaveTextContent("Bronze card");
  });

  it("shows no picker and no tag when the server sent no card (flag off or table missing)", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap({ ...MY_PROFILE, card: undefined }));
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    const card = await screen.findByTestId("profile-card");
    expect(card).not.toHaveAttribute("data-card-style");
    expect(screen.queryByTestId("card-style-section")).toBeNull();
    expect(apiMock.getCardStyles).not.toHaveBeenCalled();
  });

  it("shows no tag for the plain starter card", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap({ ...OTHER_PROFILE, card: { id: "starter", name: "Plain" } }));
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    const card = await screen.findByTestId("profile-card");
    expect(card).not.toHaveTextContent("Plain card");
  });

  it("shows the Gauntlet champion badge and style from the stored result", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(wrap(GAUNTLET_PROFILE));
    apiMock.getCardStyles.mockResolvedValue(STYLES_GAUNTLET_CHAMPION);
    render(<SimLeagueProfile publicId="Xk3mPq9aZt2L" />);
    await screen.findByTestId("profile-card");
    expect(screen.getAllByTestId("badge-row")[0]).toHaveTextContent("Gauntlet champion");
    expect(screen.getByTestId("profile-card")).toHaveAttribute("data-card-style", "gauntlet_champion");
  });
});

describe("the leaderboard", () => {
  it("adds a quiet ring to a row with a style, none to the plain card or a row without one", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValue({
      ok: true, reason: "", scope: "season", season: null, page: 1, page_size: 25, pages: 1, total: 3, ranked_people: 3, you: null,
      entries: [boardEntry(1, { card: { id: "gold_foil", name: "Gold foil" } }), boardEntry(2, { card: { id: "starter", name: "Plain" } }), boardEntry(3)],
    });
    render(<SimLeagueLeaderboard />);
    await screen.findAllByTestId("board-row");
    expect(screen.getAllByTestId("card-ring")).toHaveLength(1);
    expect(screen.getByTestId("card-ring")).toHaveAttribute("data-style", "gold_foil");
  });
});

describe("the Gauntlet page", () => {
  it("shows the prize line only when the server sends it", async () => {
    apiMock.getGauntlet.mockResolvedValue({ ...gauntletSignup, prize: "Champion wins a rare badge and a card style that cannot be bought." });
    const a = render(<SimGauntletPage />);
    expect(await screen.findByTestId("gauntlet-prize")).toHaveTextContent("Champion wins a rare badge and a card style that cannot be bought.");
    a.unmount();
    apiMock.getGauntlet.mockResolvedValue(gauntletSignup);
    render(<SimGauntletPage />);
    await screen.findByRole("heading", { name: "The Gauntlet", level: 1 });
    expect(screen.queryByTestId("gauntlet-prize")).toBeNull();
  });
});
