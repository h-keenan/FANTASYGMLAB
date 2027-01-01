// NOTE: the `.ts` extension here is required, not stylistic — this module
// is also imported by queryKeys.test.ts, which runs directly under plain
// Node's own module loader (no bundler to resolve an extensionless
// specifier). See tsconfig.json's `allowImportingTsExtensions` comment and
// backgroundRetry.ts for the same pattern.
import { userScopeKey } from './authScope.ts';

/**
 * Shared React Query key factories — kept in one place so two screens that
 * fetch the same endpoint (e.g. Dashboard's matchup card and MatchupScreen
 * itself both call getLeagueMatchup) land on the exact same cache entry
 * instead of each keeping its own copy.
 *
 * Every key below is rooted at `userScopeKey()` — `['user', <supabase user
 * id>]` — centrally, here, rather than each screen interpolating a user id
 * by hand. This is what prevents cross-account cache leakage: two different
 * Supabase users requesting the same league id land on two structurally
 * different cache entries (`['user', 'alice-id', 'league', '123', ...]` vs
 * `['user', 'bob-id', 'league', '123', ...]`), so switching accounts can
 * never read back a previous account's cached response just because a
 * league id matches. See authScope.ts for how the scope id itself is
 * tracked, and AuthContext.tsx for the sign-out/account-switch cache
 * clearing that backs this up as defense in depth.
 */
// Every league read that takes a valuation lens carries it as the LAST key segment (after the endpoint name), so a lens change
// is a different cache entry and a redraft league's Non-Dynasty numbers never share an entry with Dynasty ones.
export const queryKeys = {
  gameKeyPlayers: (gameId: string) => [...userScopeKey(), 'nfl-game', gameId, 'key-players'] as const,
  /** The one-time league settings check (lib/leagueSettingsCheck.ts). */
  settingsCheck: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'settings-check'] as const,
  dashboard: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'dashboard', lens] as const,
  teamRankings: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'team-rankings', lens] as const,
  managerTendencies: (leagueId: string) =>
    [...userScopeKey(), 'league', leagueId, 'manager-tendencies'] as const,
  managerTendencyDetail: (leagueId: string, rosterId: string | number) =>
    [...userScopeKey(), 'league', leagueId, 'manager-tendencies', String(rosterId)] as const,
  teamSheet: (leagueId: string, rosterId: string | number) =>
    [...userScopeKey(), 'league', leagueId, 'team-sheet', String(rosterId)] as const,
  teamProfile: (leagueId: string, rosterId: string | number) =>
    [...userScopeKey(), 'league', leagueId, 'team-profile', String(rosterId)] as const,
  guillotine: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'guillotine', lens] as const,
  matchup: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'matchup', lens] as const,
  // Dashboard's "new recap ready" module — also shared by Alerts,
  // LeagueDetail, RecapScreen's own default (current-recap) load, and
  // GmOrb's "Where to go" sheet, all via `useQuery`, same cache-first/
  // background-refetch treatment as the other keys above. RecapScreen's own
  // past-week navigation still fetches independently (a different week
  // isn't the same data any other screen reads), keyed off this same root.
  recap: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'recap'] as const,
  // Weekly Team Roundup (League Recaps > Roundup); week undefined = latest completed.
  roundup: (leagueId: string, week?: number) =>
    [...userScopeKey(), 'league', leagueId, 'roundup', week ?? 'latest'] as const,
  // TeamsScreen's own metric-independent roster data (re-derived per-metric
  // client-side rather than refetched — see that screen's `baseRows` memo).
  teamProfiles: (leagueId: string) =>
    [...userScopeKey(), 'league', leagueId, 'team-profiles'] as const,
  leagueRosters: (leagueId: string) =>
    [...userScopeKey(), 'league', leagueId, 'league-rosters'] as const,
  leagueInfo: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'info'] as const,
  // GET .../games/season-sim: the free season-odds baseline (playoff + title).
  seasonSim: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'season-sim', lens] as const,
  tradeOddsEffect: (leagueId: string, lens: string, send: string, receive: string, hasPicks: boolean) =>
    [...userScopeKey(), 'league', leagueId, 'trade-odds-effect', lens, send, receive, hasPicks] as const,
  playoffOdds: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'playoff-odds', lens] as const,
  draftOrderRule: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'draft-order-rule'] as const,
  commissionerIntegrity: (leagueId: string, draftOrder: string) =>
    [...userScopeKey(), 'league', leagueId, 'commissioner-integrity', draftOrder] as const,
  commissionerLineups: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'commissioner-lineups', lens] as const,
  waivers: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'waivers', lens] as const,
  myRoster: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'my-roster'] as const,
  // GET .../rankings at the default lens: the GM orb's player-name search
  // pool (only names/ids are read from it, so the lens doesn't matter).
  leagueRankings: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'rankings'] as const,
  // MyTeamScreen's suggested starters/bench — also the same endpoint
  // PlayerDetailScreen's roster-recommendation enrichment fetch hits, though
  // that one's still a plain fetch-on-mount (out of scope for this pass).
  keepers: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'keepers', lens] as const,
  myTeam: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'my-team', lens] as const,
  myTeamNeeds: (leagueId: string, lens: string) =>
    [...userScopeKey(), 'league', leagueId, 'my-team-needs', lens] as const,
  // PlayerDetailScreen's Stats tab payload — keyed by player id only (no
  // other params affect the response), but still user-scoped: the response
  // includes user-specific fields (e.g. premium-entitlement gating), so a
  // free account must never read back a premium account's cached payload
  // for the same player, or vice versa, on a shared device.
  // The league is a second part, because points per game follow its scoring; the player alone stays the prefix of every extra.
  playerQuickView: (playerId: string) =>
    [...userScopeKey(), 'player-quick-view', playerId] as const,
  playerQuickViewInLeague: (playerId: string, leagueId: string | null | undefined) =>
    [...userScopeKey(), 'player-quick-view', playerId, 'in-league', leagueId ?? 'none'] as const,
  // Daily rating snapshots (PQV value chart) and the Trade Hub buy-low / sell-high list.
  playerRatingHistory: (playerId: string) =>
    [...userScopeKey(), 'player-rating-history', playerId] as const,
  // 365-day history behind the Player Detail value trend (30 / 90 / 1Y are sliced on the device); separate from the 90-day PQV key.
  playerRatingHistoryYear: (playerId: string) =>
    [...userScopeKey(), 'player-rating-history-365', playerId] as const,
  // Player Detail's next-game tile (the Schedule tab reads the same endpoint).
  // The league is part of the key: the projections on it are in that league's scoring.
  playerSchedule: (playerId: string, leagueId?: string | null) =>
    [...userScopeKey(), 'player-schedule', playerId, 'in-league', leagueId ?? 'none'] as const,
  playerValueSignals: () => [...userScopeKey(), 'player-value-signals'] as const,
  // PortfolioScreen's cross-league GET /v1/portfolio — no per-league params
  // (the lens is server-defaulted), so this is a single flat key per user,
  // same shape as any other user-scoped-but-otherwise-global query here.
  portfolio: () => [...userScopeKey(), 'portfolio'] as const,
  // Progressive Portfolio (PortfolioScreen): the saved-leagues index and
  // each league's own row, cached independently so a revisit paints every
  // row instantly and only refetches what's stale.
  portfolioIndex: () => [...userScopeKey(), 'portfolio', 'index'] as const,
  portfolioExposure: () => [...userScopeKey(), 'portfolio', 'exposure'] as const,
  // GET /v1/me, read by the GM orb for the PRO tags on paid destinations.
  mePlan: () => [...userScopeKey(), 'me-plan'] as const,
  // The signed-in person's active saved leagues (id, league id, name): ONE read the league switcher on every tab and the GM orb menu share.
  savedLeagues: () => [...userScopeKey(), 'saved-leagues'] as const,
  // The newest league alerts the GM orb counts unread ones from (a cached count, not a read per open).
  orbAlerts: (leagueId: string) => [...userScopeKey(), 'league', leagueId, 'orb-alerts'] as const,
  founderAnalytics: (window: string) => [...userScopeKey(), 'founder-analytics', window] as const,
  portfolioLeague: (leagueId: string) => [...userScopeKey(), 'portfolio', 'league', leagueId] as const,
};
