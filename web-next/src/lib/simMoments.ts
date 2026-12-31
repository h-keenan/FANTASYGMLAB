// Fantasy Sim "moments": the small celebrations around a draft pick, a played week and a streak, and the Celebrations setting that
// turns them off. Pure (its one import is the account reset registry): web and the app keep byte-identical copies (scripts/check_lib_twins.mjs).

import { registerAccountCacheReset } from "./accountCaches.ts";

/** Per-device storage key of the Celebrations setting. Absent means on: the setting defaults to on. */
export const SIM_CELEBRATIONS_KEY = "fd.sim.celebrations";

export function simCelebrationsParse(raw: string | null | undefined): boolean {
  return raw !== "off";
}

export function simCelebrationsSerialize(on: boolean): string {
  return on ? "on" : "off";
}

/** "Jalen Pruitt" -> "J. Pruitt". Suffixes stay with the surname. */
export function simMomentShortName(name: string | null | undefined): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
  const last = suffix.test(parts[parts.length - 1]) && parts.length > 2 ? `${parts[parts.length - 2]} ${parts[parts.length - 1]}` : parts[parts.length - 1];
  return `${parts[0][0].toUpperCase()}. ${last}`;
}

export type SimMomentTone = "good" | "neutral" | "warm";

/** The grade a draft pick gets when it lands, from how far the pick went over (or under) his average draft slot. Never an F. */
export function simPickMomentGrade(valueOverAdp: number | null | undefined): { letter: string; tone: SimMomentTone; line: string } {
  const v = typeof valueOverAdp === "number" && Number.isFinite(valueOverAdp) ? valueOverAdp : 0;
  const rounded = Math.round(v);
  const letter = v >= 14 ? "A" : v >= 5 ? "A-" : v >= 1 ? "B+" : v >= -3 ? "B" : v >= -8 ? "C+" : v >= -14 ? "C" : "C-";
  const tone: SimMomentTone = letter.startsWith("A") || letter.startsWith("B") ? "good" : "warm";
  const line = rounded > 0 ? `+${rounded} over his slot` : rounded < 0 ? `${Math.abs(rounded)} under his slot` : "Right on his slot";
  return { letter, tone, line };
}

/** The word under a board row's grade: "+6 slots", "Fair", "-4 slots". */
export function simPickBoardNote(valueOverAdp: number | null | undefined): string {
  const v = Math.round(typeof valueOverAdp === "number" && Number.isFinite(valueOverAdp) ? valueOverAdp : 0);
  if (v === 0 || Math.abs(v) <= 1) return "Fair";
  return `${v > 0 ? "+" : "-"}${Math.abs(v)} slots`;
}

/**
 * The "Your board so far" rows under the pick-reveal card: your last three picks, newest first. The pick being revealed is
 * already in `board` (the draft response includes it), so it is held back until the card has flipped: showing "J. Pruitt
 * Rd 1, #7" under a face-down card spoils the reveal. Once `revealed`, it is included (and the view animates it in).
 */
export function simBoardRows<T extends { pick_no: number }>(board: T[], current: { pick_no: number }, revealed: boolean): T[] {
  const visible = revealed ? board : board.filter((p) => p.pick_no !== current.pick_no);
  return visible.slice(-3).reverse();
}

/** The draft-pick banner (your pick only): shown 6s after it arrives, never longer than 8s in total without interaction. */
export const SIM_BANNER_AUTO_MS = 6000;
export const SIM_BANNER_MAX_MS = 8000;
/** The cross-fade when a newer pick replaces the visible one (opacity only, also under reduced motion). */
export const SIM_BANNER_FADE_MS = 140;
/** How far up (px) a drag has to travel to count as a swipe-up dismiss. */
export const SIM_BANNER_SWIPE_PX = 40;

/** A new pick joins the banner queue: newest first, and the same pick number never appears twice. */
export function simBannerPush<T extends { pick_no: number }>(queue: T[], pick: T): T[] {
  return [pick, ...queue.filter((p) => p.pick_no !== pick.pick_no)];
}

/** The X clears only the visible (newest) pick; older ones then surface in turn. */
export function simBannerDismissVisible<T>(queue: readonly T[]): T[] {
  return queue.slice(1);
}

/** The "+N more" chip: how many older picks are waiting behind the visible one, shown only when 2 or more are (else 0 = no chip). */
export function simBannerMoreCount(queueLength: number): number {
  const waiting = Math.max(0, queueLength - 1);
  return waiting >= 2 ? waiting : 0;
}

/**
 * Milliseconds left before the banner dismisses itself. `restartedAt` is when the 6s clock last started (a pick arrived, or the
 * player let go after touching / collapsing); `shownAt` is when the banner went up with nobody interacting. The 8s ceiling
 * stops a run of fresh picks from keeping it up forever.
 */
export function simBannerRemainingMs(now: number, restartedAt: number, shownAt: number): number {
  return Math.max(0, Math.min(restartedAt + SIM_BANNER_AUTO_MS, shownAt + SIM_BANNER_MAX_MS) - now);
}

/** Whether a drag of `dy` px (negative = up) is a swipe-up dismiss. */
export function simBannerSwipedUp(dy: number): boolean {
  return dy <= -SIM_BANNER_SWIPE_PX;
}

/** "YOUR PICK · RD 2, #18" */
export function simBannerEyebrow(pick: { round: number; pick_no: number }): string {
  return `YOUR PICK · RD ${pick.round}, #${pick.pick_no}`;
}

const POSITION_WORDS: Record<string, string> = {
  QB: "quarterback",
  RB: "running back",
  WR: "wide receiver",
  TE: "tight end",
  K: "kicker",
  DEF: "defense",
  DST: "defense",
  DL: "defensive lineman",
  LB: "linebacker",
  DB: "defensive back",
};

/** The polite screen-reader line: "Your pick, round 2, number 18, J. Chase, wide receiver, grade A minus". */
export function simBannerAnnouncement(pick: { round: number; pick_no: number; value_over_adp?: number | null; player: { name: string; pos?: string | null } }): string {
  const grade = simPickMomentGrade(pick.value_over_adp).letter.replace("+", " plus").replace("-", " minus");
  const pos = pick.player.pos ? (POSITION_WORDS[pick.player.pos.toUpperCase()] ?? pick.player.pos) : "";
  return ["Your pick", `round ${pick.round}`, `number ${pick.pick_no}`, simMomentShortName(pick.player.name), pos, `grade ${grade}`].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------------------
// Notices on the pinned banner: every action notice / error of the Sim (roster is full, trade completed, a waiver claim won or
// lost) shows in the same top banner as the draft pick, so it is visible wherever the page is scrolled. The queue, the "+N more"
// chip and the 6s / 8s clock are the pick banner's own rules (simBannerMoreCount, simBannerDismissVisible, simBannerRemainingMs).

export type SimNoticeTone = "success" | "accent" | "warning" | "danger" | "muted";

/** The player a notice is about (a waiver result): his face on the banner, a tap opens his quick view. */
export interface SimNoticePlayer {
  id: string;
  name: string;
  pos?: string | null;
  team?: string | null;
  headshot_id?: string | null;
}

export interface SimBannerNotice {
  /** Unique per notice; the same id replaces the queued one (a repeated waiver result never banners twice). */
  id: string;
  tone: SimNoticeTone;
  /** The one line that matters ("Your roster is full"). */
  title: string;
  /** An optional second, smaller line ("Another team claimed him first"). */
  line?: string;
  player?: SimNoticePlayer;
  /** Tap on the banner body: opens the player quick view. */
  onOpen?: () => void;
  /** One optional action button ("Make room"). */
  action?: { label: string; run: () => void };
}

/** A new notice joins the queue: newest first, and the same id never appears twice. */
export function simNoticePush(queue: readonly SimBannerNotice[], notice: SimBannerNotice): SimBannerNotice[] {
  return [notice, ...queue.filter((n) => n.id !== notice.id)];
}

/** The polite screen-reader line for a notice: "Claim won, J. Chase, Added to your roster". */
export function simNoticeAnnouncement(notice: Pick<SimBannerNotice, "title" | "line">): string {
  return [notice.title, notice.line].filter(Boolean).join(". ");
}

/** The one notice store both the Sim screens (writers) and the banner host (reader) share. Module state: one banner per app. */
let noticeQueue: readonly SimBannerNotice[] = [];
let noticeSeq = 0;
const noticeListeners = new Set<() => void>();
const emitNotice = () => noticeListeners.forEach((l) => l());

export const simNoticeStore = {
  get: (): readonly SimBannerNotice[] => noticeQueue,
  subscribe(listener: () => void): () => void {
    noticeListeners.add(listener);
    return () => {
      noticeListeners.delete(listener);
    };
  },
  /** Show a notice. Without an id a fresh one is made, so the same words twice in a row banner twice. Returns the id. */
  push(notice: Omit<SimBannerNotice, "id"> & { id?: string }): string {
    noticeSeq += 1;
    const id = notice.id ?? `n${noticeSeq}`;
    noticeQueue = simNoticePush(noticeQueue, { ...notice, id });
    emitNotice();
    return id;
  },
  /** Replace the whole queue (the banner's X, swipe or timer). */
  set(next: readonly SimBannerNotice[]): void {
    noticeQueue = next;
    emitNotice();
  },
  clear(): void {
    noticeQueue = [];
    emitNotice();
  },
};

interface StandingRowLike {
  is_you?: boolean;
  wins?: number;
  losses?: number;
  ties?: number;
  rank?: number;
  rank_prev?: number | null;
}

interface StarterRowLike {
  pts?: number;
  flag?: string | null;
  player?: { name?: string } | null;
}

interface RecapLike {
  kind?: string;
  your_game?: {
    result?: string;
    your_pts?: number;
    opp_pts?: number;
    opponent_name?: string;
    optimal_pts?: number;
    starters?: StarterRowLike[];
  } | null;
  standings?: StandingRowLike[] | null;
}

function ordinal(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

export interface SimWeekStamp {
  /** The stamp letter: W, L or T. */
  letter: "W" | "L" | "T";
  tone: SimMomentTone;
  /** "4-2, up to 3rd" / "3-3, still 5th". */
  caption: string;
  /** "Pruitt led you with 31.4" / "Close one, 17.2 points sat on your bench". */
  note: string | null;
  yours: number;
  theirs: number;
  opponent: string;
}

/** What the win / loss stamp says after a played week. Null for a bye or a week with no game. */
export function simWeekStamp(recap: RecapLike | null | undefined): SimWeekStamp | null {
  const g = recap?.your_game;
  if (!g || typeof g.your_pts !== "number" || typeof g.opp_pts !== "number") return null;
  const letter = g.result === "win" ? "W" : g.result === "loss" ? "L" : "T";
  const you = recap?.standings?.find((row) => row.is_you);
  let caption = letter === "W" ? "Win" : letter === "L" ? "Loss" : "Tie";
  if (you && typeof you.wins === "number" && typeof you.losses === "number" && recap?.kind !== "playoff") {
    const record = `${you.wins}-${you.losses}${you.ties ? `-${you.ties}` : ""}`;
    const rank = typeof you.rank === "number" ? you.rank : null;
    const prev = typeof you.rank_prev === "number" ? you.rank_prev : null;
    const move = rank === null ? "" : prev === null || prev === rank ? `, still ${ordinal(rank)}` : rank < prev ? `, up to ${ordinal(rank)}` : `, down to ${ordinal(rank)}`;
    caption = `${record}${move}`;
  }
  const margin = g.your_pts - g.opp_pts;
  const benchLeft = typeof g.optimal_pts === "number" ? Math.round((g.optimal_pts - g.your_pts) * 10) / 10 : 0;
  const top = (g.starters ?? []).filter((s) => s.player?.name && !s.flag && typeof s.pts === "number").sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0))[0];
  let note: string | null = null;
  if (letter === "L" && benchLeft > 0 && benchLeft > Math.abs(margin)) note = `Close one, ${benchLeft.toFixed(1)} points sat on your bench`;
  else if (top && top.player?.name) note = `${simMomentShortName(top.player.name)} led you with ${(top.pts ?? 0).toFixed(1)}`;
  return { letter, tone: letter === "W" ? "good" : "neutral", caption, note, yours: g.your_pts, theirs: g.opp_pts, opponent: g.opponent_name ?? "" };
}

interface AchievementLike {
  key?: string;
  icon?: string;
  detail?: string;
  tier?: number | null;
  progress?: { target?: number } | null;
}

/** The number a streak badge shows in its disc ("5" for a 5-win streak); null for every other badge. */
export function simStreakNumber(a: AchievementLike | null | undefined): number | null {
  if (!a || !/(^|_)streak$/.test(String(a.key ?? "")) ) return null;
  const fromDetail = /(\d+)/.exec(String(a.detail ?? ""));
  if (fromDetail) return Number(fromDetail[1]);
  if (typeof a.tier === "number" && a.tier > 0) return a.tier;
  if (a.progress && typeof a.progress.target === "number") return a.progress.target;
  return null;
}

// Banners say things about one account's leagues: gone when the signed-in account changes.
registerAccountCacheReset(() => simNoticeStore.clear());
