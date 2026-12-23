import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SimNoticeBannerHost } from "@/components/SimMoments";
import { useSimNotifications } from "@/components/SimNotificationBell";
import type { SimCtx } from "@/components/SimGameParts";
import { api } from "@/lib/api";
import { simNoticeStore } from "@/lib/simMoments";
import type { SimNotification } from "@/lib/simNotifications";
import { applySessionUser, resetUserStorageForTests, userGet } from "@/lib/userStorage";

vi.mock("@/lib/api", () => ({ api: { getSimNotifications: vi.fn() } }));
vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: ({ name }: { name: string }) => <span data-testid="avatar">{name}</span> }));
vi.mock("@/components/SimGameParts", () => ({ SimPlayerChip: () => <span />, simToneColor: () => "var(--color-accent)" }));

const mocked = api as unknown as { getSimNotifications: ReturnType<typeof vi.fn> };

const chase = { id: "p1", name: "Ja'Marr Chase", pos: "WR", team: "CIN", headshot_id: "1" };
const item = (seq: number, kind: "claim_won" | "claim_lost", extra: Partial<SimNotification> = {}): SimNotification => ({
  id: `${kind}:${seq}:0`, seq, week: 3, kind, icon: "waiver", headline: `${kind}: x`, target: { screen: "team", player_id: "p1" }, player: chase, ...extra,
});

function Harness({ ctx }: { ctx: SimCtx }) {
  useSimNotifications(ctx);
  return null;
}

const mkCtx = (openPlayer = vi.fn(), tick = 0) => ({ gameId: "g1", game: { status: "in_season", week: 3, pending: {} }, tick, openPlayer }) as unknown as SimCtx;

describe("waiver results reach the pinned banner once", () => {
  beforeEach(() => {
    window.localStorage.clear();
    simNoticeStore.clear();
    resetUserStorageForTests();
    applySessionUser("u1");
    mocked.getSimNotifications.mockReset();
  });

  it("a first load is silent, the next week's results banner once each, a reload never repeats them, and a tap opens the player", async () => {
    const openPlayer = vi.fn();
    // First load of this game: an old result already exists. It is not replayed.
    mocked.getSimNotifications.mockResolvedValue({ ok: true, items: [item(5, "claim_won")], seq: 5 });
    const { rerender, unmount } = render(<><SimNoticeBannerHost /><Harness ctx={mkCtx(openPlayer, 0)} /></>);
    await act(async () => {});
    expect(simNoticeStore.get()).toEqual([]);
    expect(userGet("fgl:sim-banner-seen:g1")).toBe("5");

    // The week advances: a won and a lost claim arrive.
    mocked.getSimNotifications.mockResolvedValue({ ok: true, items: [item(20, "claim_lost", { reason: "taken" }), item(19, "claim_won"), item(5, "claim_won")], seq: 20 });
    rerender(<><SimNoticeBannerHost /><Harness ctx={mkCtx(openPlayer, 1)} /></>);
    await act(async () => {});
    expect(simNoticeStore.get().map((n) => n.title)).toEqual(["Claim lost: J. Chase", "Claim won: J. Chase"]);
    expect(screen.getByTestId("notice-banner")).toHaveTextContent("Claim lost: J. Chase");
    expect(screen.getByTestId("notice-banner")).toHaveTextContent("Another team got him first");
    expect(screen.getByTestId("avatar")).toBeInTheDocument();
    expect(userGet("fgl:sim-banner-seen:g1")).toBe("20");

    // Tapping the banner opens his quick view.
    screen.getByRole("button", { name: /Open Ja'Marr Chase/ }).click();
    expect(openPlayer).toHaveBeenCalledWith(expect.objectContaining({ id: "p1", name: "Ja'Marr Chase" }));

    // A reload (fresh mount, same server data) banners nothing again.
    unmount();
    simNoticeStore.clear();
    render(<><SimNoticeBannerHost /><Harness ctx={mkCtx(openPlayer, 0)} /></>);
    await act(async () => {});
    expect(simNoticeStore.get()).toEqual([]);
  });
});
