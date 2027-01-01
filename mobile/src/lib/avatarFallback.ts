// Shared (web + mobile twin, byte-identical): the ONE fallback chain behind every player picture.
//
//   1. real headshot (Sleeper id)           -- skipped for generated/made-up players (no id)
//   2. our own helmet in the team's colours -- team defenses only (their Sleeper "player id" is the team code)
//   3. monogram: initials on the position colour -- always available, never an empty or black circle
//
// A source that fails to load is recorded by its `key`; `pickAvatarSource` then returns the next one. The monogram can
// not fail, so the chain always ends on something visible.

import { teamHelmetColors } from "./teamHelmet.ts";

export const SLEEPER_HEADSHOT_BASE = "https://sleepercdn.com/content/nfl/players";

export type AvatarSource =
  | { kind: "headshot"; key: string; url: string }
  | { kind: "helmet"; key: string; team: string }
  | { kind: "monogram"; key: string; label: string; position: string | null };

export interface AvatarFallbackInput {
  playerId?: string | null;
  name?: string | null;
  /** Caller-supplied initials / code; wins over initials derived from `name`. */
  label?: string | null;
  position?: string | null;
  team?: string | null;
  /** Share cards and other exported images: never draw a real photo or team mark, only the monogram. */
  monogramOnly?: boolean;
}

/** Sleeper's real player ids are numeric. Sample / generated players use made-up ids ("s1", "w1") that can only 404 on the CDN. */
export function isRealHeadshotId(id: string | null | undefined): boolean {
  return !!id && /^\d+$/.test(id.trim());
}

const DEFENSE_POSITIONS = new Set(["DEF", "DST", "D/ST", "DEFENSE"]);

export function isDefensePosition(position: string | null | undefined): boolean {
  return !!position && DEFENSE_POSITIONS.has(position.toUpperCase());
}

/** "Ja'Marr Chase" -> "JC"; one word -> first two letters; nothing usable -> "?". */
export function monogramFromName(name: string | null | undefined): string {
  const words = (name ?? "")
    .replace(/[.,]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(jr|sr|ii|iii|iv|v)$/i.test(w));
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** The label drawn in the monogram: the caller's short label (or initials made from a longer one), else initials from the name, else the team code, else "?". */
export function avatarMonogram(input: AvatarFallbackInput): string {
  const label = input.label?.trim();
  // Initials or a team code (up to 3 letters, no spaces) are drawn as given. A caller that passed a whole name ("Test Q", "Aaron")
  // gets its initials instead: a name never overflows the circle.
  if (label) return label.length <= 3 && !/\s/.test(label) ? label : monogramFromName(label);
  if (input.name?.trim()) return monogramFromName(input.name);
  if (input.team?.trim()) return input.team.trim().toUpperCase().slice(0, 3);
  return "?";
}

/** Every source this player can try, best first. Always ends with the monogram. */
export function avatarChain(input: AvatarFallbackInput): AvatarSource[] {
  const chain: AvatarSource[] = [];
  if (input.monogramOnly) {
    chain.push({ kind: "monogram", key: "monogram", label: avatarMonogram(input), position: input.position ?? null });
    return chain;
  }
  const id = input.playerId?.trim() || null;
  const defense = isDefensePosition(input.position);
  // A defense's Sleeper id is its team code, which has no headshot, so it goes straight to the helmet.
  if (isRealHeadshotId(id) && !defense) chain.push({ kind: "headshot", key: `headshot:${id}`, url: `${SLEEPER_HEADSHOT_BASE}/${id}.jpg` });
  if (defense) {
    const helmet = teamHelmetColors(input.team ?? id);
    if (helmet) chain.push({ kind: "helmet", key: `helmet:${helmet.code}`, team: helmet.code });
  }
  chain.push({ kind: "monogram", key: "monogram", label: avatarMonogram(input), position: input.position ?? null });
  return chain;
}

/** First source that has not already failed to load. The monogram never fails, so this always returns one. */
export function pickAvatarSource(input: AvatarFallbackInput, failedKeys: readonly string[]): AvatarSource {
  const chain = avatarChain(input);
  return chain.find((s) => s.kind === "monogram" || !failedKeys.includes(s.key)) ?? chain[chain.length - 1];
}
