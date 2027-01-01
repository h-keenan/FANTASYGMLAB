import { useEffect, useState } from "react";

import { api, type RankedPlayer } from "@/lib/api";

const EMPTY: RankedPlayer[] = [];
export const PLAYER_SEARCH_MIN_CHARS = 2;
/** Rows the compact pickers (GM orb, Games add) show. */
export const PLAYER_SEARCH_MAX_RESULTS = 5;
export const PLAYER_SEARCH_DEBOUNCE_MS = 250;

/** Appends search matches the loaded rankings window does not already hold.
 * The window (top-N by value) keeps its order; extras are by definition ranked
 * below it, so they follow in the server's match order. Never drops a row. */
export function mergeSearchMatches(pool: RankedPlayer[], extras: RankedPlayer[]): RankedPlayer[] {
  if (extras.length === 0) return pool;
  const seen = new Set(pool.map((p) => p.player_id));
  const added = extras.filter((p) => !seen.has(p.player_id));
  return added.length === 0 ? pool : [...pool, ...added];
}

export const PLAYER_LOOKUP_MAX_IDS = 25;

/** Players for `ids` that the loaded rankings `pool` does not already hold,
 * resolved by exact id over the whole league pool (so a player ranked below
 * the window still resolves from a URL/share link). Merge the result with
 * mergeSearchMatches. Returns [] when nothing is missing or on failure. */
export async function fetchMissingPlayersById(
  leagueId: string,
  lens: string,
  ids: readonly string[],
  pool: readonly RankedPlayer[],
  options?: { /** Reject instead of leaving players out, for a caller that would otherwise say something untrue about them. */ strict?: boolean },
): Promise<RankedPlayer[]> {
  const have = new Set(pool.map((p) => p.player_id));
  const missing = [...new Set(ids.filter((id) => id && !have.has(id)))];
  if (!leagueId || missing.length === 0) return [];
  const out: RankedPlayer[] = [];
  for (let i = 0; i < missing.length; i += PLAYER_LOOKUP_MAX_IDS) {
    try {
      const res = await api.getLeaguePlayersByIds(leagueId, missing.slice(i, i + PLAYER_LOOKUP_MAX_IDS), lens);
      out.push(...res.players);
    } catch (error) {
      if (options?.strict) throw error;
      // Fail open: the windowed pool still works.
    }
  }
  return out;
}

/** Players matching `query` from the whole league pool, fetched server-side so
 * anyone ranked below the loaded rankings window is still searchable. Returns
 * [] for short queries and on failure (the windowed list keeps working).
 * `pending` is true from the first keystroke until the server answers, so a
 * picker can show "Searching..." instead of a premature "No players match". */
export function useLeaguePlayerSearchState(
  leagueId: string,
  lens: string,
  query: string,
  options?: { availableOnly?: boolean; /** Bumped by the caller's Try again: reads the same search once more. */ attempt?: number },
): { players: RankedPlayer[]; pending: boolean; failed: boolean } {
  // Results are stored with the key they answer, so a short/changed query is
  // derived to [] at render time instead of calling setState inside the effect.
  const [answer, setAnswer] = useState<{ key: string; players: RankedPlayer[]; failed?: boolean }>({ key: "", players: [] });
  const term = query.trim();
  const availableOnly = options?.availableOnly === true;
  const attempt = options?.attempt ?? 0;
  const key = `${leagueId}|${lens}|${availableOnly}|${term}|${attempt}`;
  useEffect(() => {
    if (!leagueId || term.length < PLAYER_SEARCH_MIN_CHARS) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      (availableOnly ? api.searchLeaguePlayers(leagueId, term, lens, undefined, true) : api.searchLeaguePlayers(leagueId, term, lens))
        .then((res) => {
          if (!cancelled) setAnswer({ key, players: res.players });
        })
        .catch(() => {
          // A failed search is not "no matches": the caller says it could not search.
          if (!cancelled) setAnswer({ key, players: [], failed: true });
        });
    }, PLAYER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [leagueId, lens, term, key, availableOnly]);
  const active = Boolean(leagueId) && term.length >= PLAYER_SEARCH_MIN_CHARS;
  const answered = active && answer.key === key;
  return { players: answered ? answer.players : EMPTY, pending: active && !answered, failed: answered && Boolean(answer.failed) };
}

/** Players only; see useLeaguePlayerSearchState. */
export function useLeaguePlayerSearch(leagueId: string, lens: string, query: string, options?: { availableOnly?: boolean }): RankedPlayer[] {
  return useLeaguePlayerSearchState(leagueId, lens, query, options).players;
}

/**
 * Server search for a picker sheet that keeps every match it has found while the sheet is open (`active`). A player found
 * by search and picked stays available after the search text changes or is cleared, so applying the selection never loses
 * him; the sheet's own text filter decides which of them show. Closing the sheet (or a new league or lens) starts over.
 */
export function useAccumulatedPlayerSearch(
  leagueId: string,
  lens: string,
  query: string,
  active: boolean,
  /** Bumped by the caller's Try again: reads the same search once more. */
  attempt = 0,
): { players: RankedPlayer[]; pending: boolean; failed: boolean } {
  const state = useLeaguePlayerSearchState(leagueId, lens, active ? query : "", { attempt });
  const scope = `${leagueId}|${lens}|${active ? "open" : "closed"}`;
  const [held, setHeld] = useState<{ scope: string; source: RankedPlayer[]; players: RankedPlayer[] }>({ scope, source: state.players, players: EMPTY });
  let current = held;
  if (held.scope !== scope) current = { scope, source: state.players, players: EMPTY };
  else if (held.source !== state.players) current = { scope, source: state.players, players: mergeSearchMatches(held.players, state.players) };
  if (current !== held) setHeld(current);
  return { players: current.players, pending: state.pending, failed: state.failed };
}
