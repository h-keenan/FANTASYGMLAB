/**
 * The Desk's section registry and layout rules. Pure and import-free; byte-identical twin of
 * mobile/src/lib/deskSections.ts. The server allow-list is modules/desk_layout.py (same ids, same defaults, and a
 * test in each tree keeps the three in step).
 *
 * A layout is the person's own choice of which sections are on and in what order. It is saved to the account
 * (GET/POST /v1/preferences `desk_layout`) and kept on the device so it works offline; the newest write wins.
 * Existing accounts with nothing saved get the default with no prompt, and a section added later joins at its
 * default position.
 */

export type DeskSport = "football";
export type DeskMode = "advanced";
/** What a section needs before it can show; with none of it the section hides itself. */
export type DeskDataKey = "matchups" | "actions" | "playersToday" | "tradeIdeas" | "waivers" | "news" | "none";

export interface DeskSectionDef {
  id: string;
  title: string;
  sport: DeskSport;
  modes: readonly DeskMode[];
  data: DeskDataKey;
  defaultOn: boolean;
  /** A plain destination row (not a list section). */
  row?: boolean;
  /**
   * Whether we have any real source for it today. A section without one is not listed in Edit at all (it would be a
   * switch for nothing) and never renders. player_value_changes has no per-league feed in the glance yet.
   */
  hasSource: boolean;
}

/* prettier-ignore */
export const DESK_SECTIONS: readonly DeskSectionDef[] = [
  { id: "league_scores", title: "League scores", sport: "football", modes: ["advanced"], data: "matchups", defaultOn: true, hasSource: true },
  { id: "needs_attention", title: "Needs attention", sport: "football", modes: ["advanced"], data: "actions", defaultOn: true, hasSource: true },
  { id: "players_on_now", title: "Players on now", sport: "football", modes: ["advanced"], data: "playersToday", defaultOn: true, hasSource: true },
  { id: "trade_ideas", title: "Trade ideas", sport: "football", modes: ["advanced"], data: "tradeIdeas", defaultOn: true, hasSource: true },
  { id: "waiver_targets", title: "Waiver targets", sport: "football", modes: ["advanced"], data: "waivers", defaultOn: true, hasSource: true },
  { id: "player_value_changes", title: "Player value changes", sport: "football", modes: ["advanced"], data: "none", defaultOn: false, hasSource: false },
  { id: "news", title: "News", sport: "football", modes: ["advanced"], data: "news", defaultOn: false, hasSource: true },
  { id: "practice_season", title: "Practice season", sport: "football", modes: ["advanced"], data: "none", defaultOn: true, row: true, hasSource: true },
  { id: "assistant", title: "Search FantasyDesk", sport: "football", modes: ["advanced"], data: "none", defaultOn: true, row: true, hasSource: true },
  { id: "connect_league", title: "Connect a league", sport: "football", modes: ["advanced"], data: "none", defaultOn: true, row: true, hasSource: true },
  { id: "exposure", title: "Exposure", sport: "football", modes: ["advanced"], data: "none", defaultOn: true, row: true, hasSource: true },
];

export const DESK_LAYOUT_VERSION = 1;
export const DESK_LAYOUT_MAX = 32;

export interface DeskLayoutEntry {
  id: string;
  on: boolean;
}
export interface DeskLayout {
  version: number;
  sections: DeskLayoutEntry[];
  /** Epoch ms of the last change; the newest write wins between devices. Absent on the untouched default. */
  updated_at?: number;
}

const KNOWN = new Set(DESK_SECTIONS.map((s) => s.id));

export function defaultDeskLayout(): DeskLayout {
  return { version: DESK_LAYOUT_VERSION, sections: DESK_SECTIONS.map((s) => ({ id: s.id, on: s.defaultOn })) };
}

/** A complete, valid layout from anything saved or received: unknown ids dropped, duplicates collapsed, missing sections added at their default position. */
export function normalizeDeskLayout(raw: unknown): DeskLayout {
  const out: DeskLayoutEntry[] = [];
  const seen = new Set<string>();
  const items = raw && typeof raw === "object" ? (raw as { sections?: unknown }).sections : null;
  if (Array.isArray(items)) {
    for (const item of items.slice(0, DESK_LAYOUT_MAX)) {
      const id = item && typeof item === "object" ? (item as { id?: unknown }).id : null;
      if (typeof id !== "string" || !KNOWN.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, on: (item as { on?: unknown }).on !== false });
    }
  }
  DESK_SECTIONS.forEach((def, index) => {
    if (seen.has(def.id)) return;
    let at = 0;
    for (let i = index - 1; i >= 0; i--) {
      const found = out.findIndex((e) => e.id === DESK_SECTIONS[i].id);
      if (found >= 0) {
        at = found + 1;
        break;
      }
    }
    out.splice(at, 0, { id: def.id, on: def.defaultOn });
    seen.add(def.id);
  });
  const updated = raw && typeof raw === "object" ? (raw as { updated_at?: unknown }).updated_at : undefined;
  const layout: DeskLayout = { version: DESK_LAYOUT_VERSION, sections: out };
  if (typeof updated === "number" && Number.isFinite(updated)) layout.updated_at = Math.floor(updated);
  return layout;
}

/** The sections Edit lists: the ones we have a real source for, in the layout's order. */
export function editableSections(layout: DeskLayout): Array<DeskSectionDef & { on: boolean }> {
  return normalizeDeskLayout(layout).sections.flatMap((e) => {
    const def = DESK_SECTIONS.find((s) => s.id === e.id);
    return def && def.hasSource ? [{ ...def, on: e.on }] : [];
  });
}

export function toggleSection(layout: DeskLayout, id: string, on: boolean, now: number): DeskLayout {
  const base = normalizeDeskLayout(layout);
  return { ...base, sections: base.sections.map((e) => (e.id === id ? { ...e, on } : e)), updated_at: now };
}

const listedFlag = (id: string) => Boolean(DESK_SECTIONS.find((s) => s.id === id)?.hasSource);

/** Move one section by `delta` places among the sections Edit lists (what Move up / Move down and a drag both do). */
export function moveSection(layout: DeskLayout, id: string, delta: number, now: number): DeskLayout {
  const base = normalizeDeskLayout(layout);
  const listed = base.sections.filter((e) => listedFlag(e.id));
  const from = listed.findIndex((e) => e.id === id);
  const to = Math.max(0, Math.min(listed.length - 1, from + delta));
  if (from < 0 || from === to) return base;
  const reordered = listed.slice();
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  // Entries with no source keep their own slots; the listed ones fill the rest in the new order.
  let cursor = 0;
  return { ...base, sections: base.sections.map((e) => (listedFlag(e.id) ? reordered[cursor++] : e)), updated_at: now };
}

/** Move `id` to the slot of `targetId` (drag and drop). */
export function moveSectionTo(layout: DeskLayout, id: string, targetId: string, now: number): DeskLayout {
  const listed = editableSections(layout);
  const from = listed.findIndex((e) => e.id === id);
  const to = listed.findIndex((e) => e.id === targetId);
  if (from < 0 || to < 0) return normalizeDeskLayout(layout);
  return moveSection(layout, id, to - from, now);
}

/** "Move up" / "Move down" availability and the spoken name, so a drag is never the only way (both platforms). */
export function moveActions(layout: DeskLayout, id: string): Array<{ key: "up" | "down"; label: string; delta: number }> {
  const listed = editableSections(layout);
  const i = listed.findIndex((e) => e.id === id);
  if (i < 0) return [];
  const title = listed[i].title;
  const out: Array<{ key: "up" | "down"; label: string; delta: number }> = [];
  if (i > 0) out.push({ key: "up", label: `Move ${title} up`, delta: -1 });
  if (i < listed.length - 1) out.push({ key: "down", label: `Move ${title} down`, delta: 1 });
  return out;
}

/** Reset to default. The reset is itself a change, so it carries a time and wins over an older save. */
export function resetLayout(now: number): DeskLayout {
  return { ...defaultDeskLayout(), updated_at: now };
}

/** Two copies of the layout (device and account): the newer `updated_at` wins; a copy that was never saved loses to one that was. */
export function newerLayout(local: DeskLayout | null | undefined, remote: DeskLayout | null | undefined): DeskLayout {
  const a = local ? normalizeDeskLayout(local) : null;
  const b = remote ? normalizeDeskLayout(remote) : null;
  if (a && b) return (b.updated_at ?? 0) > (a.updated_at ?? 0) ? b : a;
  return a ?? b ?? defaultDeskLayout();
}

/** True when the device copy is newer than what the account has, so it should be uploaded. */
export function needsUpload(local: DeskLayout | null | undefined, remote: DeskLayout | null | undefined): boolean {
  if (!local || local.updated_at === undefined) return false;
  return local.updated_at > (remote?.updated_at ?? 0);
}

export interface DeskAvailability {
  matchups: boolean;
  actions: boolean;
  playersToday: boolean;
  tradeIdeas: boolean;
  waivers: boolean;
  news: boolean;
}

/** The sections to draw, in order: on, with a real source, and (for list sections) with data. Rows always show. */
export function visibleSections(layout: DeskLayout, have: DeskAvailability): DeskSectionDef[] {
  return normalizeDeskLayout(layout).sections.flatMap((e) => {
    const def = DESK_SECTIONS.find((s) => s.id === e.id);
    if (!def || !e.on || !def.hasSource) return [];
    if (def.data !== "none" && !have[def.data]) return [];
    return [def];
  });
}
