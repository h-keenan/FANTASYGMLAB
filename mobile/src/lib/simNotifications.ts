// Twin file: web-next/src/lib/simNotifications.ts and mobile/src/lib/simNotifications.ts stay identical.
//
// The Fantasy Sim notification center (the bell): types of GET /v1/sim/games/{id}/notifications, grouping by week,
// the unread logic against the client-held read cursor, and where an item deep-links. Pure (no React, no storage).

export interface SimNotificationTarget {
  screen: "trades" | "team" | "home" | "players" | "league" | "draft" | "achievements";
  achievement_id?: string;
  rarity?: "common" | "rare" | "epic";
  player_id?: string;
  offer_id?: string;
}

import { simMomentShortName, type SimBannerNotice } from "./simMoments.ts";

export interface SimNotification {
  id: string;
  /** The event-log sequence it came from (or a stable synthetic one for state-derived items); newest first. */
  seq: number;
  /** When the event was written. An Undo deletes events and the replay reuses their seq numbers, written later: this tells the run apart. Absent on an older server. */
  at?: string;
  week: number;
  kind: string;
  /** A Fantasy Sim glyph name (SimGlyph). */
  icon: string;
  headline: string;
  target: SimNotificationTarget;
  /** claim_won / claim_lost: the player, for the banner's face (absent on an older server). */
  player?: { id: string; name: string; pos?: string | null; team?: string | null; headshot_id?: string | null };
  /** claim_lost: the engine's reason code ("taken", "roster_full", "drop_not_owned"). */
  reason?: string;
}

export interface SimNotificationsResponse {
  ok?: boolean;
  reason?: string;
  items?: SimNotification[];
  unread?: number;
  seq?: number;
  /** When the newest event was written (see SimNotification.at). */
  at?: string;
}

export type SimNotifTab = "home" | "team" | "players" | "trades" | "league";

/** Unread = items newer than the read cursor. */
export function simNotifUnread(items: readonly SimNotification[], cursor: number): number {
  return items.reduce((n, item) => n + (item.seq > cursor ? 1 : 0), 0);
}

/**
 * The More badge's sources, from the notifications the bell already loaded (no extra request): unread waiver results
 * (claim won / lost), unread injuries on the roster, and whether this week's recap is unread ("Sim week ready").
 */
export function simMoreBadgeSources(items: readonly SimNotification[], cursor: number): { waiverResults: number; rosterInjuries: number; simWeekReady: number } {
  const fresh = items.filter((i) => i.seq > cursor);
  return {
    waiverResults: fresh.filter((i) => i.kind === "claim_won" || i.kind === "claim_lost").length,
    rosterInjuries: fresh.filter((i) => i.kind === "injury").length,
    simWeekReady: fresh.some((i) => i.kind === "recap") ? 1 : 0,
  };
}

/**
 * After an Undo the log is rewritten from some seq on, and the replayed weeks come back under the same seq numbers, below a cursor kept as
 * "the highest seq ever seen". `at` (when the cursor was last moved to the newest event) says which items are replays: one at or below the
 * cursor's seq but written AFTER it is new, so the cursor drops to just before the first such item (what was read before the fork stays
 * read, and nothing else is touched). A server that does not stamp events sends no `at`: then a log whose newest number is below the
 * cursor is reset to that number. Idempotent: the cursor it returns gives the same answer again.
 */
export function simNotifReconcile(
  seq: number,
  at: string,
  items: readonly Pick<SimNotification, "seq" | "at">[],
  latest: { seq: number; at?: string },
): number {
  if (at) {
    const replayed = items.filter((i) => i.at && i.at > at && i.seq <= seq).map((i) => i.seq);
    if (replayed.length > 0) return Math.min(seq, Math.min(...replayed) - 1);
  }
  return latest.seq < seq ? latest.seq : seq;
}

/** localStorage / AsyncStorage keys of the time each cursor was last moved (see simNotifReconcile). */
export function simNotifMarkKey(gameId: string): string {
  return `fgl:sim-notif-read-at:${gameId}`;
}
export function simBannerMarkKey(gameId: string): string {
  return `fgl:sim-banner-seen-at:${gameId}`;
}

/** The new cursor when everything is read: the response's latest seq (never moves backwards). */
export function simNotifMarkAllRead(cursor: number, latestSeq: number): number {
  return Math.max(cursor, latestSeq);
}

/** Badge text: "" for none, "9+" past nine. */
export function simNotifBadge(unread: number): string {
  if (unread <= 0) return "";
  return unread > 9 ? "9+" : String(unread);
}

export interface SimNotifGroup {
  week: number;
  label: string;
  items: SimNotification[];
}

/** Items grouped by week, newest week first, newest first inside a group. Week 0 is the draft. */
export function simNotifGroups(items: readonly SimNotification[]): SimNotifGroup[] {
  const byWeek = new Map<number, SimNotification[]>();
  for (const item of [...items].sort((a, b) => b.seq - a.seq)) {
    const list = byWeek.get(item.week) ?? [];
    list.push(item);
    byWeek.set(item.week, list);
  }
  return [...byWeek.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([week, list]) => ({ week, label: week === 0 ? "Draft" : `Week ${week}`, items: list }));
}

/** The short time label on a row: "Wk 7" (the draft is "Draft"). */
export function simNotifTime(item: Pick<SimNotification, "week">): string {
  return item.week === 0 ? "Draft" : `Wk ${item.week}`;
}

/** Which tab an item opens (the draft lives on Home while it is on; the Achievements module lives on Home too). */
export function simNotifTargetTab(target: SimNotificationTarget): SimNotifTab {
  switch (target.screen) {
    case "trades":
    case "team":
    case "players":
    case "league":
      return target.screen;
    default:
      return "home";
  }
}

/**
 * The refetch key: the bell reloads only when the game itself changed (week, phase, inbox, lineup warnings, claims),
 * never on a timer. Equal keys mean "no new data possible".
 */
export function simNotifKey(game: { status?: string; week?: number; pending?: { inbox?: number; lineup_warnings?: number; claims?: number } | null }, tick = 0): string {
  const p = game.pending;
  return [game.status ?? "", game.week ?? "", p?.inbox ?? 0, p?.lineup_warnings ?? 0, p?.claims ?? 0, tick].join("|");
}

/** localStorage / AsyncStorage key of a game's read cursor. */
export function simNotifCursorKey(gameId: string): string {
  return `fgl:sim-notif-read:${gameId}`;
}

export function simNotifParseCursor(raw: string | null | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

// ---------------------------------------------------------------------------
// Waiver results on the pinned banner. A claim resolves when the week advances; the result is already a notification item
// (claim_won / claim_lost). The banner shows each one once: a per-game cursor (the highest seq already bannered) is kept apart
// from the bell's read cursor, so opening the bell never swallows a banner and a reload never repeats one.

/** localStorage / AsyncStorage key of a game's waiver-banner cursor. */
export function simBannerCursorKey(gameId: string): string {
  return `fgl:sim-banner-seen:${gameId}`;
}

/** The waiver results newer than the banner cursor, oldest first (the newest ends up on top of the queue). */
export function simWaiverBannerItems(items: readonly SimNotification[], cursor: number): SimNotification[] {
  return items
    .filter((i) => (i.kind === "claim_won" || i.kind === "claim_lost") && i.seq > cursor)
    .sort((a, b) => a.seq - b.seq);
}

/** The new banner cursor: the newest seq the server reported (never backwards). The first load of a game starts here, silently. */
export function simBannerAdvanceCursor(cursor: number, latestSeq: number): number {
  return Math.max(cursor, latestSeq);
}

const CLAIM_LOST_WHY: Record<string, string> = {
  taken: "Another team got him first",
  roster_full: "Your roster was full",
  drop_not_owned: "The player you were dropping is gone",
};

/** The banner's words for one waiver result: "Claim won: J. Chase" / "Claim lost: J. Chase" plus the real reason. */
export function simWaiverNotice(item: SimNotification): Pick<SimBannerNotice, "id" | "tone" | "title" | "line" | "player"> {
  const won = item.kind === "claim_won";
  const name = item.player ? simMomentShortName(item.player.name) : item.headline.replace(/^Claim (won|lost): /, "").replace(/ \(.*\)$/, "");
  const why = item.reason ? (CLAIM_LOST_WHY[item.reason] ?? item.reason.replace(/_/g, " ")) : "";
  return {
    id: `waiver:${item.id}`,
    tone: won ? "success" : "muted",
    title: `${won ? "Claim won" : "Claim lost"}: ${name}`,
    line: won ? "Added to your roster" : why || undefined,
    player: item.player,
  };
}
