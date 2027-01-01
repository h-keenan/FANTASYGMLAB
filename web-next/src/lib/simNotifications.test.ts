import { describe, expect, it } from "vitest";

import { simNotifBadge, simNotifCursorKey, simNotifGroups, simNotifKey, simNotifMarkAllRead, simNotifParseCursor, simNotifReconcile, simNotifTargetTab, simNotifTime, simNotifUnread, simBannerAdvanceCursor, simBannerCursorKey, simWaiverBannerItems, simWaiverNotice, type SimNotification } from "./simNotifications";

const n = (seq: number, week: number, screen: SimNotification["target"]["screen"] = "home"): SimNotification => ({ id: `k:${seq}`, seq, week, kind: "k", icon: "trade", headline: `h${seq}`, target: { screen } });

describe("simNotifications", () => {
  it("unread counts items newer than the read cursor; mark-all-read never moves the cursor back", () => {
    const items = [n(30, 3), n(20, 2), n(10, 1)];
    expect(simNotifUnread(items, 0)).toBe(3);
    expect(simNotifUnread(items, 20)).toBe(1);
    expect(simNotifUnread(items, 30)).toBe(0);
    expect(simNotifMarkAllRead(5, 30)).toBe(30);
    expect(simNotifMarkAllRead(40, 30)).toBe(40);
    expect(simNotifParseCursor("12")).toBe(12);
    expect(simNotifParseCursor("junk")).toBe(0);
    expect(simNotifParseCursor(null)).toBe(0);
    expect(simNotifCursorKey("g1")).toBe("fgl:sim-notif-read:g1");
  });
  it("badge text", () => {
    expect(simNotifBadge(0)).toBe("");
    expect(simNotifBadge(4)).toBe("4");
    expect(simNotifBadge(12)).toBe("9+");
  });
  it("groups by week, newest week first and newest item first; week 0 is the draft", () => {
    const groups = simNotifGroups([n(10, 1), n(31, 3), n(30, 3), n(5, 0), n(20, 2)]);
    expect(groups.map((g) => g.label)).toEqual(["Week 3", "Week 2", "Week 1", "Draft"]);
    expect(groups[0].items.map((i) => i.seq)).toEqual([31, 30]);
    expect(simNotifTime({ week: 7 })).toBe("Wk 7");
    expect(simNotifTime({ week: 0 })).toBe("Draft");
  });
  it("deep links map to a tab (the draft opens Home)", () => {
    expect(simNotifTargetTab({ screen: "trades" })).toBe("trades");
    expect(simNotifTargetTab({ screen: "team", player_id: "p" })).toBe("team");
    expect(simNotifTargetTab({ screen: "players" })).toBe("players");
    expect(simNotifTargetTab({ screen: "draft" })).toBe("home");
    expect(simNotifTargetTab({ screen: "home" })).toBe("home");
  });
  it("the refetch key changes only when the game changed", () => {
    const g = { status: "in_season", week: 4, pending: { inbox: 2, lineup_warnings: 1, claims: 0 } };
    expect(simNotifKey(g)).toBe(simNotifKey({ ...g }));
    expect(simNotifKey(g)).not.toBe(simNotifKey({ ...g, week: 5 }));
    expect(simNotifKey(g)).not.toBe(simNotifKey({ ...g, pending: { inbox: 3, lineup_warnings: 1, claims: 0 } }));
    expect(simNotifKey(g, 1)).not.toBe(simNotifKey(g, 0));
  });
});

describe("waiver results on the banner", () => {
  const claim = (seq: number, kind: "claim_won" | "claim_lost", extra: Partial<SimNotification> = {}): SimNotification => ({
    id: `${kind}:${seq}:0`, seq, week: 3, kind, icon: "waiver", headline: kind === "claim_won" ? "Claim won: Ja'Marr Chase" : "Claim lost: Ja'Marr Chase (taken)", target: { screen: "team", player_id: "p1" },
    player: { id: "p1", name: "Ja'Marr Chase", pos: "WR", team: "CIN", headshot_id: "1" }, ...extra,
  });

  it("only new claim results banner, oldest first, past the banner cursor", () => {
    const items = [claim(30, "claim_won"), n(25, 3), claim(20, "claim_lost", { reason: "taken" }), claim(5, "claim_won")];
    expect(simWaiverBannerItems(items, 5).map((i) => i.seq)).toEqual([20, 30]);
    expect(simWaiverBannerItems(items, 30)).toEqual([]);
    expect(simBannerAdvanceCursor(10, 30)).toBe(30);
    expect(simBannerAdvanceCursor(40, 30)).toBe(40);
    expect(simBannerCursorKey("g1")).toBe("fgl:sim-banner-seen:g1");
  });

  it("claim won: J. Surname with his face; claim lost carries the real reason", () => {
    const won = simWaiverNotice(claim(30, "claim_won"));
    expect(won).toMatchObject({ id: "waiver:claim_won:30:0", tone: "success", title: "Claim won: J. Chase", line: "Added to your roster" });
    expect(won.player?.headshot_id).toBe("1");
    const lost = simWaiverNotice(claim(20, "claim_lost", { reason: "taken" }));
    expect(lost).toMatchObject({ tone: "muted", title: "Claim lost: J. Chase", line: "Another team got him first" });
    expect(simWaiverNotice(claim(21, "claim_lost", { reason: "roster_full" })).line).toBe("Your roster was full");
    expect(simWaiverNotice(claim(22, "claim_lost", { reason: "weird_thing" })).line).toBe("weird thing");
    // an older server sends no player or reason: the headline's name still reads
    const old = simWaiverNotice({ ...claim(23, "claim_lost"), player: undefined, reason: undefined });
    expect(old.title).toBe("Claim lost: Ja'Marr Chase");
    expect(old.line).toBeUndefined();
  });
});

describe("simNotifReconcile (Undo rewrites the log, the replay reuses its seq numbers)", () => {
  const recap = (seq: number, at?: string) => ({ seq, at });

  it("drops the cursor to just before the first replayed item and leaves what was read, read", () => {
    // read up to seq 50 at T5; undo back to seq 20; the replay wrote seq 20..30 at T9
    const items = [recap(30, "T9"), recap(20, "T9"), recap(10, "T1")];
    expect(simNotifReconcile(50, "T5", items, { seq: 31, at: "T9" })).toBe(19);
  });

  it("is steady: the same answer again, and no change when nothing was replayed", () => {
    const items = [recap(30, "T9"), recap(20, "T9"), recap(10, "T1")];
    expect(simNotifReconcile(19, "T5", items, { seq: 31, at: "T9" })).toBe(19);
    expect(simNotifReconcile(50, "T5", [recap(40, "T4"), recap(10, "T1")], { seq: 51, at: "T4" })).toBe(50);
  });

  it("without a stamp falls back to resetting a cursor that is above the newest number", () => {
    expect(simNotifReconcile(50, "", [recap(30), recap(20)], { seq: 31 })).toBe(31);
    expect(simNotifReconcile(20, "", [recap(30)], { seq: 31 })).toBe(20);
  });
});
