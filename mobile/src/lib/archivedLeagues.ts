// Twin file: web-next/src/lib/archivedLeagues.ts and mobile/src/lib/archivedLeagues.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Archiving a connected league hides it from Today, the league lists and the switcher without touching the provider account.
// Pure logic and copy only (no React, no network): the row filter, the "next league" pick after archiving the current one,
// the copy (with the league's real provider name), and the Supabase read helper that works before AND after the
// saved_leagues.archived_at column exists.

import { importedPlatformLabel } from './leaguePlatform.ts';

/** What the copy says when the provider cannot be told from the league id. */
export const UNKNOWN_PROVIDER = "your league account";

/** "Sleeper" for a numeric id, the imported platform's label ("ESPN", "Yahoo", ...) for a "platform:..." id, else UNKNOWN_PROVIDER. */
export function leagueProviderName(leagueId: string | null | undefined): string {
  const id = typeof leagueId === "string" ? leagueId.trim() : "";
  if (!id) return UNKNOWN_PROVIDER;
  const imported = importedPlatformLabel(id);
  if (imported) return imported;
  return /^\d+$/.test(id) ? "Sleeper" : UNKNOWN_PROVIDER;
}

export const ARCHIVE_COPY = {
  menuItem: "Archive league",
  cancel: "Cancel",
  confirm: "Archive",
  restore: "Restore",
  toast: "League archived",
  undo: "Undo",
  hiddenBullet: "Hidden from Today, leagues and the switcher",
  alertsBullet: "Alerts for this league pause until you restore it",
  failed: "Could not update that league. Try again in a moment.",
  notReady: "Archiving is not available yet. Try again soon.",
} as const;

/**
 * Restores one league and says so when it did not work. `restore` returns false (or throws) on a failure; the notice is the
 * shared failed sentence, shown wherever the caller keeps its notices (the Archived section stays, so Restore is the way to
 * try again). Used by both the Undo toast and the Restore button so neither fails silently.
 */
export async function restoreWithNotice(
  restore: (leagueId: string) => Promise<boolean>,
  leagueId: string,
  notify: (message: string | null) => void,
): Promise<boolean> {
  notify(null);
  let ok = false;
  try {
    ok = await restore(leagueId);
  } catch {
    ok = false;
  }
  if (!ok) notify(ARCHIVE_COPY.failed);
  return ok;
}

export function archiveConfirmTitle(leagueName: string | null | undefined): string {
  const name = (leagueName ?? "").trim();
  return name ? `Archive ${name}?` : "Archive this league?";
}

export function archiveConfirmBody(leagueId: string | null | undefined): string {
  return `It leaves Today and your lists. Your history is kept and nothing changes on ${leagueProviderName(leagueId)}. You can restore it anytime.`;
}

export function archiveMenuLabel(leagueName: string | null | undefined): string {
  const name = (leagueName ?? "").trim();
  return name ? `League options for ${name}` : "League options";
}

export function restoreButtonLabel(leagueName: string | null | undefined): string {
  const name = (leagueName ?? "").trim();
  return name ? `Restore ${name}` : "Restore league";
}

/** "Archived (2)". */
export function archivedSectionTitle(count: number): string {
  return `Archived (${Math.max(0, Math.floor(count))})`;
}

/** The section is hidden entirely when nothing is archived. */
export function showArchivedSection(count: number): boolean {
  return count > 0;
}

/** "Archiving only hides a league here. Your Sleeper and ESPN accounts are untouched." from the archived leagues' own providers. */
export function archivedFootnote(leagueIds: ReadonlyArray<string | null | undefined>): string {
  const names: string[] = [];
  for (const id of leagueIds) {
    const name = leagueProviderName(id);
    if (!names.includes(name)) names.push(name);
  }
  const lead = "Archiving only hides a league here.";
  const known = names.filter((n) => n !== UNKNOWN_PROVIDER);
  if (known.length === 0 || (known.length === 1 && names.length > 1)) return `${lead} Your league account${names.length > 1 ? "s are" : " is"} untouched.`;
  if (known.length === 1) return `${lead} Your ${known[0]} account is untouched.`;
  return `${lead} Your ${known.slice(0, -1).join(", ")} and ${known[known.length - 1]} accounts are untouched.`;
}

export type ArchiveRowLike = { league_id: string; archived_at?: string | null };

export function isArchivedRow(row: object | null | undefined): boolean {
  const at = (row as { archived_at?: unknown } | null | undefined)?.archived_at;
  return typeof at === "string" && at.trim() !== "";
}

/** Rows without `archived_at` (the column is missing, or an old payload) are active. */
export function activeLeagues<T extends object>(rows: readonly T[] | null | undefined): T[] {
  return (rows ?? []).filter((row) => !isArchivedRow(row));
}

export function archivedLeagues<T extends object>(rows: readonly T[] | null | undefined): T[] {
  return (rows ?? []).filter((row) => isArchivedRow(row));
}

export type ArchiveFilter = "active" | "archived" | "all";

/** The select list for a saved_leagues read: `base` plus archived_at, unless the column is known to be missing. */
export function savedLeagueColumns(base: string, withArchivedAt: boolean): string {
  return withArchivedAt ? `${base}, archived_at` : base;
}

/** True when a Supabase error says the archived_at column does not exist yet (Postgres 42703 / "column ... does not exist"). */
export function isMissingArchiveColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { message, code } = error as { message?: unknown; code?: unknown };
  const text = typeof message === "string" ? message : "";
  return code === "42703" || (/archived_at/i.test(text) && /does not exist|could not find|schema cache/i.test(text));
}

type RawRead = { data: unknown; error: unknown };
type ReadResult<T> = { data: T[] | null; error: unknown };

/**
 * Runs a saved_leagues read and keeps the active (or archived) rows. The read asks for archived_at too and filters in code, so
 * it needs no query-builder method. Before the archived_at column exists that select errors; the read is then repeated without
 * it (every league is active, none archived), so the client works before and after the migration. A real failure still
 * surfaces untouched (only a missing-column error triggers the plain retry).
 */
export async function readSavedLeagues<T extends object>(
  run: (withArchivedAt: boolean) => PromiseLike<RawRead>,
  filter: ArchiveFilter = "active",
): Promise<ReadResult<T>> {
  let result = await run(true);
  if (isMissingArchiveColumn(result.error)) result = await run(false);
  if (result.error || !Array.isArray(result.data)) return { data: null, error: result.error };
  const rows = result.data as T[];
  if (filter === "all") return { data: rows, error: null };
  return { data: filter === "archived" ? archivedLeagues(rows) : activeLeagues(rows), error: null };
}
