import type { DeskLive, DeskMoves, GameKeyPlayers } from './deskTypes';
import { simDeviceTimeZone } from './deviceTimeZone';
import { createBasketballClient } from './basketball';
import { BAD_RESPONSE_MESSAGE, friendlyStatusMessage, isRetryableSessionLookupError } from './badDayCopy';
import type { WaiverBoard } from './waiverBoard';
import { reportRequestOutcome } from './connectivity';
import { normalizeProspectProfile, type ProspectLastSeason, type ProspectProfileResponse } from './prospectProfile';
import type { DraftSignalRow } from './draftSignals';
import type { PlayoffBracket } from './playoffBracket';
import { normalizeCollegeProspects, normalizeLeagueRankings, normalizeMe, normalizeCommissionerIntegrity, normalizeCommunityTrades, normalizeLeagueRosters, normalizeLeagueTeamProfiles, normalizeSharedCommunityTrades } from './apiDefaults';
import type { SimNotificationsResponse } from './simNotifications';
import { usableCheck, type SettingsCheck, type SettingValue } from './leagueSettingsCheck';
import { AppState } from 'react-native';
import type { VerdictAssumptions, VerdictFeedbackReason } from './verdictTrust';
import type { reportBody } from './reportProblem';
import type { TradeCaution } from './tradeCautions';

import { supabase } from './supabase';
import { simDynastyPaths } from './simPaths';
import { simBase, simLeagueIdOf, simLeagueTrades, simLeagueWrites } from './simSource';
import type * as SimGameTypes from './simGame';
import type { FriendsEnvelope, FriendFindResponse, FriendLinkResponse, FriendSendResponse, FriendSuggestionsResponse, FriendsCountResponse, FriendsPageResponse, InviteSendResponse, InviteSheetResponse } from "./simFriends";
import type { BlocksResponse, PersonCardResponse, SocialChatsResponse } from './simSocial';
import type { SimLobbyCreateBody, SimLobbyEnvelope, SimLobbyOptions } from './simLobby';
import { isRealCode, realEnvelope, type RealEnvelope, type RealOptions } from './simReal';
import type { CommissionerResponse, LobbyCommissionerResponse } from './simFriendCommissioner';
import type { TradeCentre, TradeResponse } from './simFriendTrades';
import type { FriendEditResponse, FriendPoolResponse, FriendQueueResponse, FriendSettingsEditBody } from './simFriendLeague';
import type { WaiverLog } from './simFriendWaivers';
import type { LeagueCommandResponse, LeagueEnvelope, LeagueFreeAgentsResponse, LeagueHomeResponse, LeagueJoinResponse, LeagueLineupResponse, LeagueListResponse, LeagueOptions } from './simLeagues';
import type { DraftOptions, DraftPickAnswer, DraftPoll, DraftRoom, DraftEnvelope } from './simLeagueDraft';
import type { ReactionsResponse } from './simReactions';
import type { BoardScope, LeaderboardResponse, MyRankResponse, ProfileResponse } from './simLeagueRanks';
import type { CardStylesResponse } from './simCardStyles';
import type { DailyBoardResponse, DailyTodayResponse, DailyWhich } from './simDaily';
import type { ChatBlocksResponse, ChatEnvelope, ChatReadResponse, ChatSendResponse, ChatTermsResponse } from './simChat';
import type { GauntletEnterResponse, GauntletLeaveResponse, GauntletNightResponse, GauntletResultsResponse, GauntletStateResponse } from './simGauntlet';
import type { SimForecastResponse } from './simPresentation';
import type { CandidateCompare, MoveRange } from './startSitRange';
import type { OpponentProfileResponse } from './opponentProfile';
import { previewAnswer } from './friendLeagues';
import { invitePreviewAnswer, type SimInvitePreview } from './simInvite';
import type { AgeCheckEnvelope, FriendEnvelope, FriendOptions, FriendPreview, LearnProgressEnvelope } from './friendLeagues';
import { env } from './env';
import { maskShowcaseFields, setShowcaseModeEnabled, unmaskShowcaseFields } from './showcaseMode';
import { isTransientNetworkError, withBackgroundRetry } from './backgroundRetry';
import type { DirectionCheckinAction, DirectionCheckinResponse } from './directionCheckin';
import type { MultiTeamTradeResponse, MultiTransfer } from './multiTeamTrade';
import type { MultiTeamIdeasResponse } from './multiTeamIdeas';
import { parseRetryAfterSeconds, withServerBusyRetry } from './busyRetry';
import { FREE_LEAGUE_CAP_MESSAGE, isFreeLeagueLockedBody } from './freeLeagueCap';
import type { PercentileExplorerResponse } from './percentileExplorer';
import type {
  CommissionerIntegrityResponse,
  DraftOrderRule,
  DraftOrderRuleResponse,
  VetoCheckRequest,
  VetoCheckResponse,
} from './commissionerIntegrity';
import { normalizeCommissionerLineups, type CommissionerLineupsResponse } from './commissionerLineups';
import type { LeaguesGlanceResponse } from './leaguesGlance';
import type {
  ManagerTendenciesDetailResponse,
  ManagerTendenciesSummaryResponse,
} from './managerTendencies';
import type { UsernameCheck, UsernameMe, UsernameSuggestions } from './simUsername';

/**
 * Client for services/mobile_api_service.py. Every call attaches the current
 * Supabase session's access token as a Bearer header — the API verifies it
 * against GoTrue on each request (see the service's docstring). No token,
 * no request: callers should only reach authenticated screens once signed in.
 */

export class ApiError extends Error {
  status: number;
  /** Stable machine code from the server when present (e.g. "server_busy"). */
  code?: string;
  /** Seconds from a 429/503 Retry-After hint, when the server sent one. */
  retryAfterSeconds?: number;

  constructor(status: number, message: string, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    if (code) this.code = code;
    if (retryAfterSeconds) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The settings routes answer a retryable 503 when the row could not be read or saved. An older server may still answer 200
 * with `ok: false`: that is the same failure, so it rejects here and every caller's failure path runs. Twin of web-next's requireSettingsOk. */
export function requireSettingsOk<T extends { ok?: boolean }>(result: T): T {
  if (result && result.ok === false) throw new ApiError(503, "We couldn't save that. Try again in a moment.", 'settings_unavailable');
  return result;
}

// See backgroundRetry.ts for why this exists: a request mid-flight when the
// app backgrounds can come back as a bare transport failure once the app
// resumes, and nothing else re-triggers it (useFocusEffect is React
// Navigation focus, not OS foreground/background). Tracking transitions
// here — the single choke point every API call already funnels through —
// lets authorizedRequest retry that one case transparently instead of every
// screen's fetch needing its own AppState awareness.
let backgroundTransitions = 0;
AppState.addEventListener('change', (nextState) => {
  if (nextState !== 'active') backgroundTransitions += 1;
});

// A screen like League Overview fires several of these in parallel
// (Promise.all) and each individual call is usually wrapped in its own
// `.catch(() => null)` by the caller, so a single endpoint that never
// settles doesn't just degrade that one tile — it leaves the *whole*
// screen's loading state stuck forever, since `finally { setLoading(false) }`
// never runs. That's the actual failure mode behind "I swapped leagues and
// it's just loading": a newly-opened (cold-cache) league's heavier
// endpoints — e.g. playoff_simulator.build_league_playoff_odds_cached,
// waivers_ui's pool lock — run a real Redis single-flight lock with its own
// ~15s ceiling server-side (modules/redis_cache.py's
// redis_single_flight_cache), and a request can legitimately take tens of
// seconds for a league this device hasn't warmed up yet. Nothing on the
// client ever gave up, so a slow backend round-trip (or, if the server
// truly wedges, one that never returns at all) had no way to surface as a
// recoverable error instead of an infinite spinner.
//
// REQUEST_TIMEOUT_MS is comfortably above every known server-side lock
// ceiling (15s) so a legitimately slow cold computation still gets to
// finish, but still finite — once it fires, `fetch` rejects with an
// AbortError, which transportError.ts's `isAbortOrTimeoutError` (and, via
// it, `isTransportError`/`toUserErrorMessage`) already know how to turn
// into a friendly message. That classification existed before this fetch
// ever set a `signal` — this wires up the wrapper the comment there was
// already written for.
const REQUEST_TIMEOUT_MS = 30_000;

async function performRequest<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; jsonBody?: unknown; signal?: AbortSignal; idempotent?: boolean } | undefined,
  accessToken: string,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  // A caller-supplied signal (e.g. React Query cancelling on unmount) cancels this request too.
  if (init?.signal) {
    if (init.signal.aborted) controller.abort();
    else init.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${env.apiBaseUrl}${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        // Says what this client is, so locked cards only talk about an app trial to the app.
        'X-Dgm-Client': 'app',
        ...(init?.jsonBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      // Privacy mode is display-only: masked labels never go back to the server.
      ...(init?.jsonBody !== undefined ? { body: JSON.stringify(unmaskShowcaseFields(init.jsonBody)) } : {}),
      signal: controller.signal,
    });
    reportRequestOutcome({ responded: true });
  } catch (error) {
    reportRequestOutcome({ error });
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  let body: unknown = null;
  let bodyUnreadable = false;
  try {
    body = await response.json();
  } catch {
    // Non-JSON error body (e.g. a gateway timeout page) — fall through below.
    bodyUnreadable = response.status !== 204 && response.headers.get('Content-Length') !== '0';
  }

  if (!response.ok) {
    const fields = body && typeof body === 'object' ? (body as { error?: unknown; detail?: unknown; reason?: unknown; code?: unknown }) : {};
    const friendly = friendlyStatusMessage(
      response.status,
      typeof (fields.error ?? fields.detail) === 'string' ? String(fields.error ?? fields.detail) : '',
    );
    // 4xx keeps this client's generic "Request failed (N)." fallback, which Sim call sites detect to substitute their own sentence.
    const message = /^Request failed with status/.test(friendly) ? `Request failed (${response.status}).` : friendly;
    const codeField = fields.code ?? fields.reason;
    const code = typeof codeField === 'string' ? codeField : undefined;
    throw new ApiError(response.status, message, code, parseRetryAfterSeconds(response.headers.get('Retry-After')));
  }

  // A 2xx that is not JSON is a proxy or error page (HTML), not data: a null body would crash the screen downstream.
  if (bodyUnreadable) {
    throw new ApiError(502, BAD_RESPONSE_MESSAGE, 'bad_response');
  }

  if (isFreeLeagueLockedBody(body)) {
    throw new ApiError(200, FREE_LEAGUE_CAP_MESSAGE);
  }

  return body as T;
}

async function authorizedRequest<T>(
  path: string,
  init?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; jsonBody?: unknown; signal?: AbortSignal; idempotent?: boolean },
): Promise<T> {
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !data.session) {
    // An offline refresh failure keeps the stored session (auth-js retries): that is a network problem, not a signed-out user.
    if (!data.session && sessionError && isRetryableSessionLookupError(sessionError)) {
      throw new Error('Network request failed');
    }
    throw new ApiError(401, 'Not signed in.');
  }
  const accessToken = data.session.access_token;

  const backgroundSnapshot = backgroundTransitions;
  const body = await withBackgroundRetry(
    // Server load shedding (503 server_busy + Retry-After): idempotent reads
    // wait the hinted time and retry a couple of times before surfacing.
    () =>
      withServerBusyRetry(() => performRequest<T>(path, init, accessToken), {
        canRetry: (init?.method ?? 'GET') === 'GET' || init?.idempotent === true,
        signal: init?.signal,
        isDropped: isTransientNetworkError,
      }),
    () => backgroundTransitions > backgroundSnapshot,
  );

  // Single choke point for showcase mode (lib/showcaseMode.ts): every
  // successful response leaves through here, so masking identity fields at
  // this line covers every screen at once. A no-op unless a dev has the
  // toggle on — it returns the same reference back when the flag is off.
  return maskShowcaseFields(body as T);
}

function authorizedFetch<T>(path: string, signal?: AbortSignal): Promise<T> {
  return authorizedRequest<T>(path, signal ? { signal } : undefined);
}

function authorizedPost<T>(path: string, jsonBody: unknown): Promise<T> {
  return authorizedRequest<T>(path, { method: 'POST', jsonBody });
}

function authorizedDelete<T>(path: string): Promise<T> {
  return authorizedRequest<T>(path, { method: 'DELETE' });
}

function authorizedPatch<T>(path: string, jsonBody: unknown): Promise<T> {
  return authorizedRequest<T>(path, { method: 'PATCH', jsonBody });
}

export interface MeResponse {
  ok: true;
  user: {
    id: string;
    email: string;
    entitlement: 'free' | 'premium';
    sleeper_username: string;
    // "error" means `entitlement` above is a fail-closed default because the
    // profile lookup itself failed — not necessarily this user's real plan.
    profile_status: 'ok' | 'error';
    // Where a paid plan is billed ("stripe" | "store" | "none" | "unknown"); see lib/billingSource.ts.
    billing_source?: string;
    // Saved leagues this plan allows (modules/saved_leagues.py). Server-sent
    // rather than hardcoded here so the cap lives in exactly one place.
    league_cap: number;
  };
  // Canonical Premium benefit copy — sourced from modules/premium_page.py
  // (PREMIUM_INCLUDED_NOW / MOBILE_PREMIUM_BENEFIT_LINES), the same list web's
  // Premium page renders. PaywallScreen renders these instead of an
  // independently-authored local copy; see its own hardcoded fallback for
  // when this request fails.
  premium_benefits?: string[];
  // Free-vs-Pro rows built server-side from the enforced limits
  // (modules/premium_benefits.premium_comparison); see lib/premiumComparison.ts.
  premium_comparison?: { key: string; label: string; free: string; pro: string }[];
}

/** One Sleeper league behind a username, for the add-league picker. */
export interface SleeperLeagueOption {
  league_id: string;
  name: string;
  season: string;
  total_rosters: number;
  /** Sleeper's league avatar thumbnail; empty when the league has none. */
  avatar_url?: string;
}

export interface SleeperLeagueLookupResponse {
  ok: boolean;
  // Mirrors modules/sleeper_leagues.py's LeagueLookupStatus.
  status: 'ok' | 'empty_username' | 'user_not_found' | 'no_leagues' | 'unavailable' | 'rate_limited';
  username: string;
  leagues: SleeperLeagueOption[];
  // Customer-safe copy for a non-"ok" status — show it verbatim.
  message: string;
  // True when one season's lookup failed: the list may be missing leagues (say so, offer retry).
  partial?: boolean;
  partial_message?: string;
  /** Present only when a pending ref code was sent. `pending_verification`: guest/unverified, keep the code. */
}

export type SaveLeagueReason =
  | ''
  | 'at_cap'
  | 'league_not_found'
  | 'not_available'
  // Sleeper could not answer (modules/provider_errors.py): retryable, never "league not found".
  | 'provider_unavailable'
  | 'provider_rate_limited'
  | 'provider_bad_response'
  // ESPN leagues only (modules/espn_leagues.py).
  | 'espn_team_not_selected'
  | 'mapping_too_low'
  // A swap (replaceLeagueId) did not complete and was undone, or the league to give up is not on the account.
  | 'replace_failed'
  | 'replace_league_not_found';

/** POST /v1/espn/leagues/preview. Public ESPN leagues only;
 * `league.league_key` is the id POST /v1/leagues/save takes. */
export interface EspnLeagueTeam {
  roster_id: string;
  team_name: string;
  owner_name: string;
  player_count: number;
  matched_player_count: number;
}

/** /v1/espn/credentials. The API never returns the cookie values, only whether a login is saved. */
export interface EspnCredentialsResponse {
  ok: boolean;
  available?: boolean;
  saved?: boolean;
  reason?: string;
  message?: string;
}

export interface YahooStatusResponse {
  ok: boolean;
  /** Server has Yahoo app credentials + an encryption key. */
  available?: boolean;
  connected?: boolean;
  reason?: string;
  message?: string;
}

export interface YahooLeagueOption {
  /** Our league key ('yahoo:461.l.12345:2026'); what the preview and save take. */
  league_key: string;
  yahoo_league_key: string;
  name: string;
  season: string;
  team_count: number;
  scoring_type?: string;
  is_finished?: boolean;
}

export interface YahooLeaguesResponse {
  ok: boolean;
  leagues?: YahooLeagueOption[];
  /** 'reconnect_needed' | 'not_connected' | 'yahoo_unavailable' | ... */
  reason?: string;
  message?: string;
}

export interface YahooOAuthStartResponse {
  ok: boolean;
  authorize_url?: string;
  reason?: string;
  message?: string;
}

export interface EspnLeaguePreviewResponse {
  ok: boolean;
  reason: string;
  message: string;
  /** reason 'private_league' only: true when the server can store an ESPN login. */
  can_connect?: boolean;
  platform?: 'fleaflicker' | 'mfl' | 'yahoo';
  platform_label?: string;
  league?: {
    league_key: string;
    espn_league_id?: string;
    external_league_id?: string;
    season: string;
    name: string;
    team_count: number;
  };
  teams?: EspnLeagueTeam[];
  diagnostics?: {
    teams_found: number;
    total_espn_players_seen?: number;
    total_players_seen?: number;
    canonical_matched_count: number;
    unmatched_count: number;
    matched_rate: number;
    /** Players with no confident match; left off the roster, never guessed. */
    unmapped_players?: Array<{ name: string; position: string; team: string; fantasy_team: string; reason: string }>;
  };
  features?: Array<{ feature: string; status: 'available' | 'not_available'; note: string }>;
  /** Questions the platform could not answer (lib/leagueSettingsCheck.ts). Absent on an older server. */
  settings_check?: SettingsCheck;
}

export interface SaveLeagueResponse {
  ok: boolean;
  reason: SaveLeagueReason;
  // How many leagues this account's plan may keep (see MeResponse.league_cap).
  cap: number;
  // True when the server started warming this league's first-load data;
  // follow it with getLeagueWarmupStatus.
  warming?: boolean;
  league?: {
    league_id: string;
    league_name: string;
    is_default: boolean;
  };
}

export interface MyRosterResponse {
  ok: true;
  roster: Record<string, unknown> | null;
  reason: '' | 'no_sleeper_username_linked' | 'sleeper_user_not_found' | 'not_a_member_of_league';
}

export interface LeagueResponse {
  ok: true;
  league: Record<string, unknown>;
  /** The server's one league-format decision (redraft -> 'Non-Dynasty'); the app opens on it. */
  default_lens?: ValuationLens;
}

export interface LeagueUsersResponse {
  ok: true;
  users: Array<Record<string, unknown>>;
}

export interface LeagueRostersResponse {
  ok: true;
  rosters: Array<Record<string, unknown>>;
}

export interface TeamProfile {
  team_name: string;
  owner_name: string;
  username: string;
  avatar_id: string;
  avatar_url: string;
  roster_id: number | string;
  owner_id: string;
}

export interface LeagueTeamProfilesResponse {
  ok: true;
  profiles: Record<string, TeamProfile>;
}

export interface TeamRanking {
  roster_id: string;
  team_name: string | null;
  owner_name: string | null;
  owner_username: string | null;
  avatar_url: string | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  record_label: string | null;
  points_for: number | null;
  points_against: number | null;
  /** Standings place and playoff-line label; null/absent until the league has standings. */
  standing_rank?: number | null;
  playoff_status?: string | null;
  win_pct_label?: string | null;
  points_for_label?: string | null;
  points_against_label?: string | null;
  on_playoff_line?: boolean;
  power_rank: number | null;
  power_rank_tied: boolean;
  /** Roster Power score (already served by team-rankings; used by the League Rankings list). */
  power_score?: number | null;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  franchise_score?: number | null;
  draft_capital_rank: number | null;
  draft_capital_rank_tied: boolean;
  draft_capital_score?: number | null;
  pick_count?: number | null;
  first_rounders?: number | null;
  starter_rank: number | null;
  starter_rank_tied: boolean;
  starter_score?: number | null;
  bench_rank: number | null;
  bench_rank_tied: boolean;
  bench_score?: number | null;
  age_rank: number | null;
  age_rank_tied: boolean;
  average_age: number | null;
  strategy: string | null;
  strategy_label: string | null;
  archetype: string | null;
  archetype_label: string | null;
  archetype_explanation: string | null;
  archetype_strengths: string[];
  archetype_risks: string[];
  archetype_recommendations: string[];
  // Real buy/sell pattern read off this team's actual Sleeper trade
  // history (modules.team_trade_history) — "Seller"/"Buyer"/"Neutral".
  // Context, not a new rank; Neutral covers both "no lean" and "not
  // enough trade history yet."
  trade_tendency: string;
  trade_tendency_sell_count: number;
  trade_tendency_buy_count: number;
  // Real season-to-date move count off actual Sleeper transaction history
  // (modules.manager_activity) — trades + waiver claims + free-agent moves
  // this roster has been party to so far this season. Powers the Dashboard
  // League Pulse "Most Active Manager" tile.
  transaction_activity_count: number;
  // Real future-1st-round-pick flow off actual Sleeper trade history
  // (modules.pick_flow) — backs the "Pick Hoarder"/"Pick Seller" entry in
  // team_badges below.
  firsts_acquired: number;
  firsts_sent: number;
  // Real current win/loss streak off actual weekly matchup results
  // (modules.team_streaks) — positive = active win streak, negative =
  // active losing streak. Backs the "Hot Streak"/"Cold Streak" entry in
  // team_badges below.
  current_streak: number;
  // Zero, one, or several real, data-backed team signals (Highly Active /
  // Quiet Manager, Pick Hoarder / Pick Seller, Veteran Collector / Youth
  // Builder, Hot Streak / Cold Streak, Top-Heavy Roster) — see
  // TEAM_BADGE_VISUALS in TeamsScreen.tsx for how each label renders.
  team_badges: string[];
}

export interface LeagueTeamRankingsResponse {
  ok: true;
  teams: TeamRanking[];
  reason: string;
  standings_available?: boolean;
  standings_message?: string;
  season?: string;
  week_label?: string;
  playoff_teams?: number | null;
}

// Real Monte-Carlo rest-of-season simulation result for one team — see
// modules.playoff_simulator's module docstring (backend) for the full
// methodology. `clinched`/`eliminated` are only ever true at exactly
// 100/0 — that's a structural property of the simulation, not a rounded
// display convenience, so the UI can treat them as hard facts.
export interface PlayoffOddsTeam {
  roster_id: string;
  team_name: string;
  owner_name: string | null;
  avatar_url: string | null;
  record_label: string | null;
  playoff_probability: number;
  median_final_wins: number;
  median_final_losses: number;
  median_seed: number;
  remaining_games: number;
  clinched: boolean;
  eliminated: boolean;
  /** The league's real playoff bracket status for this team once the playoffs are underway ("unknown" otherwise). */
  bracket?: PlayoffBracket;
}

export interface PlayoffOddsResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: true;
  reason: string;
  teams: PlayoffOddsTeam[];
  playoff_teams?: number;
  current_week?: number;
  regular_season_end?: number;
  weeks_remaining?: number;
  trials?: number;
  slope_fitted?: boolean;
  games_used_for_fit?: number;
  season?: string;
  /** Pro-only feature: false (with `upsell`) when the server withheld the data. */
  is_premium?: boolean;
  upsell?: { title: string; body: string; cta?: string } | null;
}

// Games (Season Simulator + Pick'em) — GET/POST .../games/*, see
// modules/games.py. Mirrors mobile/src/lib/api.ts.
export interface GamesOddsRow {
  playoff_probability: number;
  median_final_wins: number;
  median_final_losses: number;
  median_seed: number;
  title_probability?: number | null;
  clinched: boolean;
  eliminated: boolean;
}

export interface GamesSimTeam {
  roster_id: string;
  team_name: string;
  avatar_url: string | null;
  record_label: string | null;
  playoff_probability: number;
  title_probability?: number | null;
  median_seed: number;
  mine: boolean;
}

export interface GamesRosterPlayer {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  injury_status: string | null;
  tier: string | null;
}

export interface GamesSeasonSimResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: boolean;
  reason: string;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
  my_roster_id?: string;
  my_team: GamesOddsRow | null;
  teams: GamesSimTeam[];
  roster: GamesRosterPlayer[];
  playoff_teams?: number;
  /** Championship odds availability; `reason` explains an unavailable one. */
  title_odds?: { available: boolean; reason: string };
  current_week?: number;
  weeks_remaining?: number;
  trials?: number;
  slope_fitted?: boolean;
  games_used_for_fit?: number;
}

export interface GamesWhatIfResponse {
  ok: boolean;
  reason: string;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
  baseline?: GamesOddsRow;
  scenario?: GamesOddsRow;
  change?: {
    playoff_probability: number;
    median_final_wins: number;
    median_seed: number;
    within_noise: boolean;
  };
  added?: Pick<GamesRosterPlayer, "player_id" | "name" | "position" | "team">[];
  dropped?: Pick<GamesRosterPlayer, "player_id" | "name" | "position" | "team">[];
  factors?: { label: string; detail: string }[];
}

export interface RatingHistoryPoint {
  date: string;
  rating: number;
}

export interface RatingHistoryResponse {
  ok: boolean;
  /** ok = 2+ real days; insufficient_history = 0-1 so far; unavailable = storage not readable. */
  status: 'ok' | 'insufficient_history' | 'unavailable';
  points: RatingHistoryPoint[];
  span_days: number;
  first_date?: string | null;
  last_date?: string | null;
  current_rating?: number | null;
  /** First to last stored day. */
  change?: { days: number; delta: number } | null;
  /** 7/30-day changes, present only when a snapshot that old really exists. */
  changes?: { days: number; delta: number; from_date: string }[];
}

export interface ValueSignalFactor {
  label: string;
  detail: string;
}

export interface ValueSignalItem {
  player_id: string;
  name: string;
  position: string;
  team: string;
  age: number | null;
  rating: number;
  rating_change: number;
  ppg: number | null;
  games_played: number;
  production_percentile: number;
  value_percentile: number;
  gap: number;
  injury_status: string | null;
  signal: 'buy_low' | 'sell_high';
  factors: ValueSignalFactor[];
}

export interface ValueSignalsResponse {
  ok: boolean;
  /** history_building = fewer than min_span_days of snapshots; lists are empty. */
  status: 'ok' | 'history_building' | 'unavailable';
  span_days?: number;
  min_span_days?: number;
  latest_date?: string;
  baseline_date?: string;
  method?: string;
  buy_low: ValueSignalItem[];
  sell_high: ValueSignalItem[];
}

export interface TradeOddsPackageRequest {
  send_player_ids: string[];
  receive_player_ids: string[];
  has_picks?: boolean;
}

export interface TradeOddsEffectItem {
  send_player_ids: string[];
  receive_player_ids: string[];
  reason: string;
  picks_excluded?: boolean;
  baseline?: GamesOddsRow;
  scenario?: GamesOddsRow;
  change?: {
    playoff_probability: number;
    title_probability?: number | null;
    median_final_wins: number;
    median_seed: number;
    within_noise: boolean;
    title_within_noise?: boolean;
  };
  margin_points?: number;
  trials?: number;
  slope_fitted?: boolean;
  games_used_for_fit?: number;
  weeks_remaining?: number;
}

export interface TradeOddsEffectResponse {
  ok: boolean;
  /** Top-level not-ready state: premium_required, offseason, no_games_left, ... */
  reason: string;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
  results: TradeOddsEffectItem[];
}

export interface GamesPickemTeam {
  roster_id: string;
  team_name: string;
  owner_name: string | null;
  avatar_url: string | null;
  points: number;
}

export interface GamesPickemMatchup {
  matchup_id: string;
  teams: [GamesPickemTeam, GamesPickemTeam];
  my_pick: string | null;
  winner_roster_id: string | null;
  correct: boolean | null;
}

export interface GamesLeaderboardRow {
  rank: number;
  roster_id: string;
  team_name: string;
  owner_name: string | null;
  avatar_url: string | null;
  correct: number;
  graded: number;
  accuracy: number;
  mine: boolean;
}

export interface GamesPickemResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: boolean;
  available: boolean;
  reason: string;
  season?: string;
  current_week?: number;
  weeks?: number[];
  week?: number;
  phase?: "open" | "locked" | "final";
  matchups?: GamesPickemMatchup[];
  picked?: number;
  correct?: number;
  graded?: number;
  my_roster_id?: string;
  season_record?: { correct: number; graded: number };
  leaderboard?: GamesLeaderboardRow[];
  leaderboard_scope?: "league" | "you";
}

export interface GamesPickResponse {
  ok: boolean;
  available: boolean;
  reason: string;
}

export interface DraftPosture {
  label: string;
  note: string;
  tone: string;
  draft_capital_rank: number | null;
  draft_capital_rank_tied: boolean;
  draft_capital: number | null;
  future_draft_capital_rank: number | null;
  future_draft_capital_rank_tied: boolean;
  future_draft_capital: number | null;
  strategy_display: string | null;
  power_rank: number | null;
  power_rank_tied: boolean;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  first_rounders: number | null;
  pick_count: number | null;
}

export interface DraftCard {
  label: string;
  title: string;
  tone: string;
  /** Legacy "Team | Strategy | Draft #n | ..." strings, kept for one release; new clients render `rows`. */
  items: string[];
  /** Card schema 2: structured rows (see lib/draftSignals.ts). Absent on older responses. */
  rows?: DraftSignalRow[];
  schema?: number;
}

export interface AdpSource {
  source: string;
  url: string;
  format: string;
  qb_format: string;
  as_of: string | null;
  total_drafts: number | null;
}

export interface RookieAdpBoardRow {
  player_id: string;
  name: string;
  position: string;
  team: string;
  our_rank: number;
  adp: number | null;
  adp_label?: string | null;
  delta: number | null;
  verdict: "value" | "aligned" | "reach" | null;
  read: string | null;
  drafts: number | null;
  adp_est_sf?: number | null;
  adp_est_sf_label?: string | null;
  adp_est_sf_delta?: number | null;
}

export interface RookieAdpBoard {
  rows: RookieAdpBoardRow[];
  source: AdpSource | null;
  est_sf_note?: string | null;
  /** True before the NFL draft: the listed rookies would be last season's class, so none are sent. */
  class_pending?: boolean;
  class_year?: number | null;
}

export interface QuickViewAdp {
  adp: number | null;
  label: string;
  our_rank: number | null;
  delta: number | null;
  verdict: string | null;
  read: string | null;
  format: string;
  source: AdpSource | null;
}

export interface DraftCenterResponse {
  ok: true;
  reason: string;
  rookie_adp_board?: RookieAdpBoard;
  posture: DraftPosture | null;
  posture_reason: string;
  decision_cards: DraftCard[];
  partner_cards: DraftCard[];
  /** Pro-only feature: false (with `upsell`) when the server withheld the data. */
  is_premium?: boolean;
  upsell?: { title: string; body: string; cta?: string } | null;
}

export interface WaiverTeamDefenseContext {
  slots: number;
  rostered: { player_id: string; name: string; position: string; team: string }[];
  empty_slot: boolean;
  recommendations_supported: boolean;
}

export interface LineupPlayer {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  age: number | null;
  status: string | null;
  injury_status: string | null;
  /**
   * The injury tag to render — '' when healthy.
   *
   * Render THIS, never `injury_status` on its own: a weekly tag arrives on
   * `injury_status` ("Questionable"), but IR/PUP/season-ending arrives on
   * `status` with `injury_status` blank, so an `injury_status`-driven pill
   * silently hides the most unavailable players. The server resolves both
   * into one label (modules.rankings.injury_display_label).
   */
  injury_label: string;
  /** Confirmed unavailable (Out/IR/PUP) — only ever a starter when no available alternative exists. */
  ruled_out: boolean;
  tier: string | null;
  score: number | null;
  slot: string | null;
  suggested_starter: boolean;
  /**
   * Where this player actually sits in Sleeper — 'ir' or 'taxi' when the
   * manager placed them in that slot, else 'starter'/'bench' from the same
   * suggested-lineup split as `suggested_starter`. A DIFFERENT concept from
   * `injury_label`: a player can be `injury_label: 'Out'` while sitting in
   * a plain bench slot, or genuinely IR-placed while healthy-labeled.
   * Optional only for older cached responses; treat missing as 'bench' for
   * a non-starter.
   */
  roster_slot?: 'starter' | 'bench' | 'ir' | 'taxi';
  opportunity_label: string | null;
  /** 0-99 "OVR" badge — percentiled against the full league-eligible pool
   * at this position (not just this roster), same curve/gate as
   * QuickViewStats.overall_rating. Null when that position's pool was too
   * thin to rank against. */
  /** League-wide rank at his position (canonical, value based); null/absent when the pool has no rank for him. */
  /** Season points per game from the same player pool; absent/null with no games played. */
  ppg?: number | null;
  /** PPR points in the last completed week; null/absent on bye, not played, or week 1. */
  last_week_points?: number | null;
  position_rank?: number | null;
  overall_rating: number | null;
  /** In-season weekly lineup gate: 'Bye' / 'Out' / 'IR' / 'PUP' /
   * 'Suspended' when this player can't start this week, else null. Absent
   * from older API builds. See lib/lineupAvailability.ts. */
  start_ineligible_reason?: string | null;
  on_bye?: boolean;
  game_locked?: boolean;
  /** Server verdicts from modules/lineup_lock.py: a fixable Out/bye starter, vs hurt after kickoff (info only). */
  lineup_issue?: boolean;
  left_game?: boolean;
  /** The points figure this week's lineup ranked him on, and its source. */
  lineup_points?: number | null;
  lineup_points_basis?: 'projection' | 'value_estimate' | 'value' | null;
}

export type LineupBasis = 'season_value' | 'weekly_projection' | 'weekly_availability';

/** League trade-window state from Sleeper's settings.trade_deadline
 * (backend: modules.league_calendar.trade_window). Additive — absent on
 * older servers. Trades are allowed through `trade_deadline_week`; once an
 * in-season league's current week passes it, `trade_deadline_passed` is
 * true and `message` carries the user-facing copy. */
export interface TradeWindow {
  trade_deadline_week: number | null;
  current_week: number | null;
  trade_deadline_passed: boolean;
  message: string;
}

export interface KeeperPlayerInfo {
  is_keeper: boolean;
  kept_round: number | null;
  cost_round: number | null;
  cost_source: 'keeper_pick' | 'last_draft_round' | null;
  /** Estimated: player value minus the typical value at the cost round. */
  surplus: number | null;
}

export interface KeeperCandidate {
  player_id: string;
  name: string;
  position: string;
  team: string;
  value: number;
  cost_round: number;
  cost_source: string;
  surplus: number;
  is_keeper: boolean;
  reason: string;
}

export interface GuillotineResponse {
  ok: boolean;
  is_guillotine: boolean;
  reason: string;
  source?: string;
  /** The user's manual league-type setting; null/absent means Auto. */
  league_type_override?: 'guillotine' | 'standard' | null;
  week?: number | null;
  alive?: boolean;
  weeks_survived?: number;
  teams_alive?: number;
  teams_total?: number;
  /** Null unless every alive roster has a real projection. */
  chop_line?: {
    line: number;
    my_projected: number | null;
    margin: number | null;
    at_risk: boolean;
  } | null;
}

export interface KeepersResponse {
  ok: boolean;
  is_keeper_league: boolean;
  reason?: string;
  estimate_note?: string;
  players?: Record<string, KeeperPlayerInfo>;
  candidates?: KeeperCandidate[];
  recommended_ids?: string[];
  keep_count?: number;
  keep_count_basis?: 'league_setting' | 'previous_draft' | 'declared_keepers' | 'unknown';
  unpriced_count?: number;
  /** Rounds added to each keeper's cost (user-set per league, 0-3). */
  round_penalty?: number;
}

export interface PositionNeedGroup {
  position: string;
  classification: 'covered' | 'short_term_need' | 'future_risk' | string;
  reasons: string[];
  upgrade_opportunity: boolean;
  temporary_injury_pressure: boolean;
}

/** GET .../my-team-needs: the per-position room assessments My Team's Team Analysis reads. */
export interface MyTeamNeedsResponse {
  ok: boolean;
  reason: string;
  /** False when long-term construction ranks are not meaningful for this league (web-next twin). Absent on older servers. */
  show_franchise_construction?: boolean;
  /** The single clearest roster deficiency; `value` is a position code. Absent on older servers. */
  biggest_need?: { label: string; value: string; note: string; framing?: 'current' | 'offseason' } | null;
  strengths: string[];
  weaknesses: string[];
  position_groups: PositionNeedGroup[];
  /** The numbers behind each room (slot ranks, depth, aging, future gap); null when the model had no result. Absent on older servers. */
  needs_model?: NeedsModel | null;
}

export interface MyTeamResponse {
  ok: true;
  /** ISO time of the oldest last-known provider payload served because a refresh failed (429 / timeout / outage). Absent on live data. */
  sleeper_data_as_of?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  /** Rostered defenders (DL/LB/DB) in IDP leagues only; `score` is the IDP model value, null below replacement. Absent/empty otherwise. */
  /** Rostered QB/RB/WR/TE that the page cannot show (retired or no current NFL record); absent or 0 when none. */
  not_shown_count?: number;
  idp_players?: LineupPlayer[];
  reason: string;
  roster_id?: string;
  /** NFL week the suggested lineup is for (null in the offseason). */
  week?: number | null;
  lineup_basis?: LineupBasis;
  lineup_basis_label?: string;
  /** Starting slots left open: nobody eligible this week (bye / ruled out). */
  open_slots?: string[];

  /** Sleeper settings.best_ball — Sleeper sets the lineup itself, so the
   * suggested starters/bench split is replaced by one roster list. */
  best_ball?: boolean;
  lineup_advice_message?: string;
  trade_window?: TradeWindow;
}

/**
 * A suggested starter on the weekly matchup screen.
 *
 * `score` here is the same season-long value/opportunity signal the rest of
 * the app uses — deliberately NOT a weekly points projection. This codebase
 * has no weekly-projection feed and no opponent-defense-strength data, so
 * nothing on this type may be renamed to imply either (see
 * SEASON_VALUE_BASIS_LABEL in services/mobile_api_service.py).
 */
export interface MatchupStarter extends LineupPlayer {
  /** Season-form reasoning: tier, workload/opportunity label, season-value rank, injury tag. */
  why: string;
  /** This week's projection; null when no projection context exists. */
  projection?: PlayerWeekProjection | null;
  /** Real points this week (Sleeper players_points); null before lineups post. */
  actual_points?: number | null;
  game_started?: boolean | null;
  game_status?: MatchupGameStatus | null;
  /** Player-card game context (modules.nfl_schedule): opponent / home-away always, score only once final. */
  game_opponent?: string | null;
  game_is_home?: boolean | null;
  game_team_score?: number | null;
  game_opponent_score?: number | null;
  /** Share (0-1) of his own game already played, a wall-clock estimate; null before kickoff. */
  game_progress?: number | null;
  /** Real game clock from the scoreboard: "Q2 5:54", "Half", "OT 9:12", "Final". */
  game_clock_label?: string | null;
  /** Down and distance while live ("2nd & 7 at HOU 25"). */
  game_situation?: string | null;
}

/** modules.nfl_schedule.game_phase for one player's own NFL game. */
export type MatchupGameStatus = 'scheduled' | 'in_progress' | 'final';

/**
 * A player Sleeper reports as ACTUALLY starting this week for this roster —
 * real data, not a recommendation. Unlike `MatchupStarter`, `score` here is
 * still the season-value signal (for identity/context), but `actual_points`
 * is this player's REAL point total scored so far this week (live during
 * in-progress games, final once the week completes).
 */
export interface MatchupRealStarter {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  age: number | null;
  status: string | null;
  injury_status: string | null;
  injury_label: string;
  tier: string | null;
  score: number | null;
  opportunity_label: string | null;
  overall_rating: number | null;
  /** This starter's real points scored so far this week. Null only if Sleeper didn't report a value for him. */
  actual_points: number | null;
  /** This week's per-game projection (modules.player_projections) — a
   * separate, clearly-labeled figure from `actual_points`, never a
   * substitute for it. Null when the projection enrichment couldn't run
   * (best-effort; see services/mobile_api_service.py's fails-soft
   * contract) — render nothing rather than a guess. */
  projection: PlayerWeekProjection | null;
  /**
   * Whether THIS player's own NFL game has actually kicked off this week —
   * distinct from `MatchupSide.has_live_data`, which only means Sleeper has
   * locked the week's starters, not that any individual player's game has
   * begun (games across a week start at different times). A starter whose
   * game hasn't started yet still reports `actual_points === 0` from
   * Sleeper, which is NOT a real score — a client must gate on this (not on
   * `actual_points`) before treating 0 as a genuine result. Sourced from
   * modules.nfl_schedule's real kickoff time for this player's team/week.
   * Null when the signal isn't available (no resolvable team, bye week,
   * schedule fetch hiccup) — treat as unknown, never as "started".
   */
  game_started: boolean | null;
  /** "scheduled" / "in_progress" / "final" for his own game; null when unknown. */
  game_status?: MatchupGameStatus | null;
  /** Live projected final points; null unless his game is in progress. */
  projected_final?: number | null;
  /** Real kickoff instant (ISO-8601 UTC) for his game, or null. */
  game_kickoff_at?: string | null;
  game_final?: boolean | null;
  /** Player-card game context (modules.nfl_schedule): opponent / home-away always, score only once final. */
  game_opponent?: string | null;
  game_is_home?: boolean | null;
  game_team_score?: number | null;
  game_opponent_score?: number | null;
  /** Share (0-1) of his own game already played, a wall-clock estimate; null before kickoff. */
  game_progress?: number | null;
  /** Real game clock from the scoreboard: "Q2 5:54", "Half", "OT 9:12", "Final". */
  game_clock_label?: string | null;
  /** Down and distance while live ("2nd & 7 at HOU 25"). */
  game_situation?: string | null;
  /** Live stat line (non-zero tracked stats) while his game is live; the Live feed diffs these between polls. */
  stats?: Record<string, number> | null;
  /** The league lineup slot he fills, named like the suggested lineup's slots. */
  slot?: string | null;
}

export interface MatchupSide {
  roster_id: string;
  team_name: string;
  owner_name: string | null;
  avatar_url: string | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  starters: MatchupStarter[];
  /** Sum of this side's suggested starters' season-value scores. Not points. */
  season_value_total: number;
  /** Always the best-available lineup, for both sides — not necessarily the lineup Sleeper has set. */
  starters_basis: 'suggested_optimal_lineup';
  /** What this side's suggested lineup ranked on ('weekly_projection' in
   * season: byes/ruled-out never start). Absent from older API builds. */
  lineup_basis?: LineupBasis;
  lineup_basis_label?: string;
  /** Starting slots left open: nobody eligible this week (bye / ruled out). */
  open_slots?: string[];
  /**
   * This roster's ACTUAL current-week lineup, straight from Sleeper's own
   * matchup payload (`starters`/`starters_points`) — may differ from
   * `starters` above, which is this app's suggested best lineup. Empty when
   * `has_live_data` is false.
   */
  real_starters: MatchupRealStarter[];
  /** This roster's real point total for the week, from Sleeper. Null when `has_live_data` is false. */
  real_points: number | null;
  /**
   * False when Sleeper hasn't populated a real lineup for this roster yet
   * this week (matchup not started / not locked). Render `real_starters`/
   * `real_points` ONLY when this is true — otherwise they're empty/null by
   * design, not a real 0.
   */
  has_live_data: boolean;
  real_starters_basis: 'sleeper_actual_lineup';
  /** Starting slots this roster left unfilled in Sleeper. */
  real_empty_slots?: string[];
}

/** One position's expected-points edge between two lineups. */
export interface MatchupPositionEdge {
  position: string;
  my_points: number;
  opponent_points: number;
  edge: number;
  my_count: number;
  opponent_count: number;
  unmodeled: number;
  /** False when the two teams are not compared like for like; older servers omit it. */
  matched?: boolean;
  /** "fixed" for a single-position slot comparison, "flex" for the combined flex block (position "FLEX"). */
  slot_group?: "fixed" | "flex";
  /** On the flex block: each position's starter count on both sides inside it. */
  flex_mix?: Array<{ position: string; my_count: number; opponent_count: number }>;
}

export interface MatchupMovePlayer {
  player_id: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  slot: string | null;
  points: number | null;
  projection_status: PlayerWeekProjection['status'] | null;
  injury_label: string;
  weather_reason?: string | null;
}

/** One "start X over Y" change from the Sleeper lineup to the suggested one. Planner only. */
export interface MatchupSuggestedMove {
  slot: string;
  start: MatchupMovePlayer;
  over: MatchupMovePlayer | null;
  over_reason: 'bye_week' | 'ruled_out' | 'empty_slot' | null;
  /** Set when X has no projection and is shown only because the slot has no modeled alternative. */
  start_note?: string | null;
  gain: number | null;
  /** Forecast-weather reasons behind this move (empty/absent: show nothing). */
  weather_notes?: MatchupWeatherNote[];
  locked: boolean;
  /** Projected / low / high for both players plus the win-probability lean. */
  range?: MoveRange | null;
}

export type MatchupGameState = 'pregame' | 'live' | 'between_games' | 'final';

/** modules.matchup_win_probability output; `available` false when coverage is too thin. */
export interface MatchupWinProbability {
  available: boolean;
  reason?: 'no_starters' | 'insufficient_coverage';
  probability?: number;
  my_projected_total?: number;
  opponent_projected_total?: number;
  coverage?: { my: number; opponent: number };
  imputed_starters?: { my: number; opponent: number };
  /** Plain-words caveat when starters were counted at a replacement-level week. */
  note?: string;
}

export interface MatchupComparison {
  my_season_value: number;
  opponent_season_value: number;
  margin: number;
  edge: 'you' | 'opponent' | 'even';
  headline: string;
  basis: 'season_value';
  basis_label: string;
}

/** This week's REAL score comparison, from Sleeper's own live points. Null until both sides have `has_live_data`. */
export interface MatchupRealComparison {
  my_points: number;
  opponent_points: number;
  margin: number;
  edge: 'you' | 'opponent' | 'even';
  basis: 'sleeper_actual_lineup';
  basis_label: string;
}

export interface MatchupResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  /** Where this team stands in the league's real playoff bracket; null on not-ready states, "unknown" when unreadable. */
  playoff_bracket?: PlayoffBracket | null;
  ok: true;
  /** Sleeper's current week (league settings.leg) — null when the league hasn't started one. */
  week: number | null;
  my_team: MatchupSide | null;
  opponent: MatchupSide | null;
  comparison: MatchupComparison | null;
  /** Real current-week score comparison — null when either side lacks live data yet. */
  real_comparison: MatchupRealComparison | null;
  basis: 'season_value';
  basis_label: string;
  reason: string;
  win_probability?: MatchupWinProbability | null;
  game_state?: MatchupGameState | null;
  position_edges?: { actual: MatchupPositionEdge[] | null; suggested: MatchupPositionEdge[] } | null;
  suggested_moves?: MatchupSuggestedMove[] | null;
  open_slots?: string[];
  /** Sleeper settings.best_ball — suggested-lineup sections are hidden. */
  best_ball?: boolean;
  lineup_advice_message?: string;
  /** Imported leagues only: starters on either side we could not match to a FantasyDesk player. */
  platform?: string;
  unmapped_players?: { name: string; position: string; team: string; slot?: string; fantasy_team: string }[];
  /** ISO instant Sleeper's live scores in this payload were really fetched. */
  as_of?: string;
  /** Age of those scores at response time, in seconds. */
  as_of_age_seconds?: number;
  /** NFL games are in progress right now (server-side live policy). */
  live?: boolean;
  /** Seconds a client should wait between refreshes while live; null otherwise. */
  poll_after_seconds?: number | null;
  /** Latest big plays, newest first (max 3); empty when no live games / no events. */
  big_plays?: MatchupBigPlay[];
}

/** A big play (TD, long gain, turnover, 2-pt) inferred from live stat-line changes between polls. */
export interface MatchupBigPlay {
  id: string;
  /** Epoch ms the change was noticed (not the play clock). */
  at: number;
  player_id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  side: "mine" | "opponent";
  /** Fantasy points swing for that side under the league's scoring. */
  points: number;
  description: string;
  /** Several things landed between polls (a combined drive). */
  approx: boolean;
  /** Real game clock when the play was noticed ("Q2 6:32"). */
  clock?: string | null;
  /** Read from the current stat line ("2 TD so far"), not a play noticed between polls. */
  so_far?: boolean;
}

/** One slot of a proposed lineup sent to POST .../matchup/what-if. */
/** GET /v1/leagues/{id}/live-activity — compact real-score snapshot (modules/live_activity.py). */
export interface LiveActivitySnapshot {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: true;
  available: boolean;
  reason: string;
  week: number | null;
  game_state: 'live' | 'final' | 'pregame' | 'between_games' | null;
  /** Server verdict: true only while real games are running and both sides have live points. */
  should_run: boolean;
  me: { team_name: string; points: number | null };
  opponent: { team_name: string; points: number | null };
  margin: number | null;
  win_probability: number | null;
}

export interface MatchupWhatIfSlot {
  slot: string;
  player_id: string | null;
}

export interface MatchupWhatIfBullet {
  tone: 'pro' | 'con' | 'neutral';
  text: string;
}

/** One roster player who could fill the slot being edited, with pros and cons
 * computed server-side (modules.matchup_what_if). Bye / out / locked players
 * come back with `selectable: false`. */
export interface MatchupWhatIfCandidate {
  player: MatchupStarter;
  selectable: boolean;
  /** True when this player is already in the lineup (he would trade places). */
  currently_starting?: boolean;
  blocked_reason: 'bye' | 'out' | 'locked' | null;
  points_delta: number | null;
  /** Whole-percent change in this matchup's win probability. */
  win_probability_delta: number | null;
  win_probability_after: MatchupWinProbability | null;
  bullets: MatchupWhatIfBullet[];
  /** Projected / low / high vs the current occupant plus the win-probability lean. */
  compare?: CandidateCompare | null;
}

export interface MatchupWhatIfResponse {
  ok: boolean;
  reason: string;
  best_ball?: boolean;
  /** The edited lineup's starters (empty slots omitted). */
  lineup?: MatchupStarter[];
  win_probability?: MatchupWinProbability;
  position_edges?: MatchupPositionEdge[];
  candidates?: {
    slot: string;
    slot_locked: boolean;
    current_player_id: string | null;
    candidates: MatchupWhatIfCandidate[];
  } | null;
}

export interface PlayerSummary {
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
  team: string | null;
  status: string | null;
  injury_status: string | null;
  age: number | null;
  number: number | null;
  years_exp: number | null;
}

export interface PlayersResponse {
  ok: true;
  players: Record<string, PlayerSummary>;
}

/** One position-relevant raw stat plus its position-group percentile (Players' stat sort). Mirrors web-next. */
export interface RankedPlayerStat {
  key: string;
  label: string;
  value: number;
  format: 'count' | 'yards' | 'td' | 'points' | 'ppg' | 'share' | 'rate';
  percentile: number | null;
}

export interface RankedPlayer {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  age: number | null;
  status: string | null;
  injury_status: string | null;
  tier: string | null;
  score: number | null;
  overall_rank: number | null;
  position_rank: number | null;
  rank_unavailable_reason: string | null;
  opportunity_label: string | null;
  // Optional rather than `| null` because several screens (Waivers, Alerts,
  // Trade Hub, MyTeam, TeamRoster) hand-build a lean player of this shape
  // from their own payloads to navigate into Player Detail; only the real
  // /rankings wire rows carry this, and Player Detail fetches its own copy
  // from /quick-view regardless.
  usage_trend?: UsageTrend | null;
  /** 0-99 "OVR" badge — percentiled against the full ranked pool at this
   * position, same curve/gate as QuickViewStats.overall_rating. Null when
   * that position's pool was too thin to rank against. Optional for the
   * same hand-built-row reason as `usage_trend` above. */
  overall_rating?: number | null;
  /** Position-relevant stats from GET .../rankings (Players stat sort); absent on hand-built rows. */
  stats?: RankedPlayerStat[];
}

export interface LeagueRankingsResponse {
  ok: true;
  players: RankedPlayer[];
}

/** One defender's IDP model value (GET .../idp/values): same 0-10,000 scale
 * as offensive values, but a model estimate, not a market price. */
export interface IdpValueRow {
  player_id: string;
  name: string;
  position: string;
  family: 'DL' | 'LB' | 'DB';
  team: string | null;
  age: number | null;
  injury_status: string | null;
  value: number;
  ppg: number;
  projected_points: number;
  points_over_replacement: number;
  confidence: 'high' | 'medium' | 'low';
  idp_rank: number;
}

/** A defender projected below this league's replacement level: listed so he
 * can be picked as a trade asset, with no value (shown as a dash). */
export interface IdpBelowReplacementRow {
  player_id: string;
  name: string;
  position: string;
  family: 'DL' | 'LB' | 'DB';
  team: string | null;
  age: number | null;
  injury_status: string | null;
  value: null;
}

/** `idp: false` (and no rows) for any league that does not start defenders. */
export interface LeagueIdpValuesResponse {
  ok: boolean;
  idp: boolean;
  players: IdpValueRow[];
  below_replacement_ids?: string[];
  /** Only with `includeBelow`. */
  below_replacement_players?: IdpBelowReplacementRow[];
  unscored_keys?: string[];
  reason?: string;
  method?: string;
}

// player_id/name/position/team/age/status/injury_status/tier/score are the
// same shape as RankedPlayer, but position_rank/overall_rank here are
// wire-relative (rank among available free agents), not the league-global
// canonical_* rank /rankings returns — deliberately separate, matching
// services/mobile_api_service.py's get_league_waivers.
export interface WaiverPlayer {
  player_id: string;
  /** Season PPG (null with no games). */
  ppg?: number | null;
  name: string | null;
  position: string | null;
  team: string | null;
  age: number | null;
  status: string | null;
  injury_status: string | null;
  tier: string | null;
  opportunity_label: string | null;
  score: number | null;
  position_rank: number | null;
  overall_rank: number | null;
  stale_free_agent: boolean;
  injury_replacement_fit: boolean;
  /** How this player can be acquired right now (modules/acquisition_status.py, from Sleeper's waiver rules): an instant add, on waivers, game-locked until the league's waiver day, or unknown. Null/absent on an older server. */
  acquisition?: 'free_agent_now' | 'on_waivers' | 'locked_until_waivers' | 'unknown' | null;
  /** Why, in one plain sentence (never empty when `acquisition` is set). */
  acquisition_reason?: string;
  /** Latest time a waiver hold ends (on_waivers only); never guessed for locked players. */
  acquisition_until?: string | null;
  /** False for a player with no recorded NFL game and no real news that he will play (modules/waiver_never_played.py). Absent on older servers: treat as true. */
  recommendable?: boolean;
  /** One plain clause saying why a player with no game on record is recommended anyway; "" otherwise. */
  zero_game_news?: string;
  /** True when the lineup model says this add fills a need; false for value / stash rows. */
  fills_need?: boolean;
  /** Best stash at the top need when no one on the wire would start there. */
  stash_for_need?: boolean;
  /** Worth far more lineup points than the best fix at the biggest need (one chip, lineup_ppw). */
  bigger_upgrade?: boolean;
  /** Lineup points per week the add is worth on this roster (null when not priced). */
  lineup_ppw?: number | null;
  injury_replacement_note: string;
  // Sleeper's GLOBAL trending-add signal (modules.sleeper.trending_add_rank_map
  // / modules.waivers_ui.annotate_sleeper_trending_add on the backend) —
  // cross-league, last-24h add velocity across every league on Sleeper, NOT
  // scoped to this league. Deliberately distinct from this app's own
  // internal "usage trending up/down" role signal (see RankedPlayer's
  // usage_trend) — never present this as "trending in your league."
  sleeper_trending_add: boolean;
  // Sleeper's own 24h global add count when sleeper_trending_add is true;
  // null when not trending or the count is unavailable.
  sleeper_trending_add_count: number | null;
  // 1-indexed rank within Sleeper's global trending-add list (1 = most
  // added across all of Sleeper in the last 24h); null when not trending.
  sleeper_trending_add_rank: number | null;
  // This week's real NFL opponent (context only — never factored into
  // score/position_rank/overall_rank above). Null in the offseason/draft
  // or when the team code has no schedule match.
  opponent: string | null;
  opponent_is_home: boolean | null;
  /** Matchup-difficulty tier for this free agent's upcoming opponent AT
   * THEIR POSITION (modules.player_projections.
   * team_defense_points_allowed_by_position — the same signal/shape the
   * Matchup tab's weekly per-game projections already use, and the same
   * tier values Player Detail's Schedule tab shows as
   * ScheduleWeek.opponent_defense_tier). Context only, same "never
   * overweighted" contract as opponent/opponent_is_home above — never
   * factored into score/position_rank/overall_rank. Null whenever there's
   * no opponent, no sampled data for that opponent/position, or too few
   * sampled games for a reliable tier. */
  opponent_defense_tier: 'tough' | 'average' | 'weak' | null;
  /** 0-99 "OVR" badge — percentiled against the full league-eligible pool
   * at this position (rostered players included), NOT the wire-relative
   * free-agent-only pool position_rank/overall_rank above use. Same
   * curve/gate as QuickViewStats.overall_rating; null when that position's
   * pool was too thin to rank against. */
  overall_rating: number | null;
}

export interface WaiverFaabGuidance {
  low_bid: number;
  high_bid: number;
  pct_low: number;
  pct_high: number;
  remaining: number | null;
  dollars_known: boolean;
  label: string;
  /** False in leagues that don't run FAAB (Sleeper settings.waiver_type
   * != 2): every dollar/percent field is zero and `why` carries the
   * waiver-claim guidance. Absent from older servers — treat as true. */
  applicable?: boolean;
  waiver_mode?: WaiverMode;
  /** Short evidence-backed explanation of the bid ("3 teams need a RB and
   * 2 of them have more FAAB than you"), or the claim guidance. */
  why?: string;
  reasons?: string[];
  /** How much real market data backed the bid; "low" means a wider range. */
  data_confidence?: "high" | "medium" | "low";
}

/** Sleeper settings.waiver_type: 2 = faab, 1 = reverse_standings, 0 = rolling. */
export type WaiverMode = "faab" | "rolling" | "reverse_standings" | "unknown";

export interface WaiverPriorityAdd extends WaiverPlayer {
  /** A starter-level free agent with a game still ahead this week: add him now, no bid. */
  steal_available?: boolean;
  recommendation_label: string;
  recommendation_tone: string;
  /** Null-safe: clients must render a missing/non-applicable bid. */
  faab: WaiverFaabGuidance | null;
  /** Real need-fit/standout-value confidence for this recommendation
   * (High/Medium/Low — modules.waivers_logic.waiver_recommendation), the
   * same already-computed signals that ranked it into Priority Adds. Same
   * confidence language Trade Hub's cards already use. */
  confidence_label: string;
  confidence_reason: string;
  /** Names the player of yours this add backs up (handcuff) or covers for (injured starter); "" when neither. */
  handcuff_of?: string;
  injury_cover_for?: string;
  /** Real NFL schedule note (bye, playoff-week matchups); "" when nothing notable. */
  schedule_note?: string;
  bye_week?: number | null;
  /** One plain line from modules.waivers_logic.waiver_recommendation weighing need, upgrade size, age/upside, competition and posture; same text as confidence_reason when a badge shows. */
  recommendation_reason?: string;
  // Display-only role flag (modules/usage_trends.py); never feeds the score, rank or bid.
  // usage_flag_status says why usage_flag is null ("unavailable" = no weekly stats loaded).
  usage_flag?: Pick<UsageFlag, 'key' | 'label' | 'tone' | 'explanation'> | null;
  usage_flag_status?: string;
  /** True for a Free caller: the server omitted usage_flag (advanced usage is Pro). */
  usage_locked?: boolean;
  /** "Add X, drop Y" (modules.drop_candidates). Absent when drops could not be computed: see model_status. */
  drop_suggestion?: DropSuggestion;
}

// Shared shape for every endpoint that gates part of its own response by
// Premium — see docs/paywall audit: this mirrors web's real (server-side)
// gates, not just a UI hint.
export interface EntitlementGateInfo {
  is_premium: boolean;
}

/** modules.model_status payload: which degraded path (if any) produced an answer. */
export interface ModelStatus {
  degraded: boolean;
  reasons: { code: string; message: string }[];
}

/** modules.roster_value_model.RosterLimits.to_public: the real roster shape. */
export interface RosterState {
  active_limit: number | null;
  active_count: number;
  open_spots: number | null;
  is_full: boolean;
  reserve_slots: number;
  reserve_used: number;
  taxi_slots: number;
  taxi_used: number;
}

export interface DropEffect {
  /** Expected lineup points over the rest of the season (negative = loses points). */
  lineup_points_ros: number;
  lineup_points_per_week: number;
  this_week: number;
  /** Market value change (add minus drop), healthy-equivalent. */
  value_delta: number;
  score: number;
  weeks: number;
}

export interface DropPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  age: number | null;
  status: string;
  injury_status: string;
  value: number;
  start_share: number;
  usage_flag: string | null;
  reasons: string[];
  effect: DropEffect;
  action?: "drop" | "move_to_ir";
  why?: string;
  /** Standalone list only: the adds whose card names this player as the cut. */
  named_for?: string[];
}

/** "Add X, drop Y" for one waiver target (modules.drop_candidates.suggest_drop_for_add). */
export interface DropSuggestion {
  status: string;
  add: { player_id: string; name: string; position: string };
  roster: RosterState;
  /** False when a roster spot is open (no drop needed); null when the league's roster limit is unknown. */
  drop_required: boolean | null;
  drop: DropPlayer | null;
  alternatives: DropPlayer[];
  no_good_drop: boolean;
  cheapest?: DropPlayer | null;
  why: string;
  protected_count?: number;
}

/** "Players you could drop", worst first (modules.drop_candidates.droppable_players). */
export interface DroppablePlayers {
  players: DropPlayer[];
  total: number;
  protected_count: number;
  candidates_checked: number;
  /** Players hidden behind Premium (Free sees the first few). */
  locked_count: number;
  roster?: RosterState;
}

export interface NeedsSlotRank {
  slot: string;
  rank: number;
  of: number;
  pct: number;
  ppg: number;
}

export interface NeedsPosition {
  position: string;
  tier: "primary" | "secondary" | "watch" | "covered";
  score: number;
  starters: number;
  weakest_slot: NeedsSlotRank;
  slot_ranks: NeedsSlotRank[];
  upgrade: { ppw: number; ros: number; name: string; player_id: string; ppg: number | null };
  healthy_count: number;
  required_depth: number;
  depth_short: number;
  injured_starters: string[];
  aging_starters: string[];
  future_gap: boolean;
  reasons: string[];
}

/** modules.roster_value_model.assess_needs: per-position needs with the numbers behind them. */
export interface NeedsModel {
  model_version: string;
  needed_positions: string[];
  biggest_need: string | null;
  weakest_position: string | null;
  no_need: boolean;
  headline: string;
  positions: NeedsPosition[];
  league_size: number;
  basis: string;
  dynasty: boolean;
  model_status: ModelStatus;
}

/** Roster-full check (modules.drop_candidates.plan_trade_overflow): set only when a
 * trade would leave the roster over the league's limit. The verdict/idea numbers
 * already include these cuts. */
export interface RosterOverflow {
  need: number;
  drops: DropPlayer[];
  satisfied: boolean;
  /** Net effect of the cuts alone (lineup points and value). */
  effect: DropEffect | null;
  roster: RosterState;
  incoming_to_ir?: string[];
  active_after: number;
  active_limit: number;
  /** Set when no player could be named safely (e.g. untouchables unreadable). */
  unavailable?: string;
}

export interface WaiversResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: true;
  players: WaiverPlayer[];
  /** Free-agent defenders (DL/LB/DB) in IDP leagues only. Absent/empty otherwise. */
  idp_players?: WaiverPlayer[];
  /** Team-defense (D/ST) context: real slot count and rostered D/ST only. No D/ST ranking or recommendations exist. */
  team_defense?: WaiverTeamDefenseContext;
  priority_adds: WaiverPriorityAdd[];
  /** Additive Waiver Board (modules/waiver_board.py); null when the roster model could not be built. */
  waiver_board?: WaiverBoard | null;
  needed_positions: string[];
  available_count?: number;
  avg_wire_score?: number;
  faab_remaining?: number | null;
  faab_initial?: number | null;
  /** Sleeper settings.waiver_type; faab_enabled false = no dollar bids. */
  waiver_mode?: WaiverMode;
  faab_enabled?: boolean;
  // Secondary waiver board (Stash Candidates / Watchlist Depth / FAAB
  // Shortlist) — empty for Free, populated for Premium. Matches web's
  // modules/waivers_ui.py Premium-only gate.
  stash_candidates: WaiverPlayer[];
  watchlist_candidates: WaiverPlayer[];
  faab_targets: WaiverPlayer[];
  entitlement: EntitlementGateInfo;
  /** Free only: advanced usage (chips, "Usage:" lines, role-change drop reasons) is withheld; drives the teaser. */
  usage_gate?: UsageGate | null;
  /** Shared roster-value model (modules.roster_value_model). Null when it failed: see model_status. */
  needs_model?: NeedsModel | null;
  roster_state?: RosterState | null;
  droppable_players?: DroppablePlayers | null;
  model_status?: ModelStatus;
  reason: string;
}

// Matches modules/league_value_settings.py's VALUATION_LENS_TO_SCORE_FIELD keys.
export type ValuationLens = 'Dynasty' | 'Rebuild' | 'Non-Dynasty';

export interface NewsItem {
  title: string | null;
  link: string | null;
  source: string | null;
  summary: string | null;
  published_ts: number | null;
  event_type: string | null;
  speculative: boolean;
  /** Other outlets that reported the same story (player news with group_duplicates). */
  also_reported_by?: Array<{ source: string | null; link: string | null }>;
  // GET /v1/news only sends these when the backend resolved a player
  // (absent otherwise — never guessed client-side). matched_players is the
  // two-player case (e.g. a trade), exactly two entries.
  matched_player?: string | null;
  matched_player_id?: string | null;
  matched_player_position?: string | null;
  matched_player_team?: string | null;
  matched_players?: NewsMatchedPlayer[] | null;
}

export interface NewsMatchedPlayer {
  matched_player: string | null;
  matched_player_id: string | null;
  matched_player_position: string | null;
  matched_player_team: string | null;
}

export interface NewsFeedStatus {
  /** ok | warming_up (nothing cached yet) | stale (nothing recent). */
  state: 'ok' | 'warming_up' | 'stale';
  last_updated_ts: number;
  message: string;
}

export interface NewsResponse {
  ok: true;
  items: NewsItem[];
  status?: NewsFeedStatus;
}

export type RosterRelationship = 'starter' | 'bench' | 'taxi' | 'ir' | null;

export interface AlertItem extends NewsItem {
  alert_key: string;
  read: boolean;
  matched_player: string | null;
  matched_player_id: string | null;
  // Sourced from the same roster slice matched_player_id resolves against
  // — null whenever the matched name isn't resolvable against the current
  // roster (e.g. a name-matched player no longer rostered), never guessed.
  matched_player_position: string | null;
  matched_player_team: string | null;
  matched_player_tier: string | null;
  relevance_reason: string | null;
  roster_relationship: RosterRelationship;
  /** Fantasy Sim friends league alerts only (lib/simAlerts.ts): the app screen the row opens, and its parameters. `link` is the web page. */
  sim_screen?: string | null;
  sim_params?: Record<string, string> | null;
}

export type AlertsReason =
  | ''
  | 'no_sleeper_username_linked'
  | 'sleeper_user_not_found'
  | 'not_a_member_of_league'
  | 'empty_roster'
  | 'no_player_data';

export interface AlertsResponse {
  ok: true;
  items: AlertItem[];
  reason: AlertsReason;
  /** Weekly roundup pointer card; absent/null offseason or on older backends. */
  roundup_notice?: RoundupNotice | null;
}

export type TeamStrategy =
  | 'contender'
  | 'fringe_contender'
  | 'retool'
  | 'rebuild'
  | 'tank';

export interface GmStanceResponse {
  ok: boolean;
  strategy: TeamStrategy;
  /** False when nothing has been chosen yet and `strategy` is just the
   * "retool" fallback — lets the UI nudge for a real pick instead of
   * treating the default as an explicit one. The POST reports it too, so
   * "Reset to Auto" (which clears the stored stance) can be told apart
   * from setting one; older API builds omit it on the POST. */
  is_set?: boolean;
}

// Labels for the underlying TeamStrategy value the age-curve math keys on.
// No longer its own rendered control (see GmStanceContext/GmStanceHeaderButton
// — GM Stance / Team Situation merge, product decision 2026-09-26): kept
// only so code that already has a TeamStrategy value can show its label.
export const TEAM_STRATEGY_OPTIONS: Array<{ value: TeamStrategy; label: string }> = [
  { value: 'contender', label: 'Contender' },
  { value: 'fringe_contender', label: 'Fringe Contender' },
  { value: 'retool', label: 'Retool' },
  { value: 'rebuild', label: 'Rebuild' },
  { value: 'tank', label: 'Tank' },
];

/**
 * Team Situation is now the single source of truth for BOTH: it still only
 * ever biases trade-idea rationale TEXT server-side
 * (modules.trade_ideas.apply_team_stance_framing) AND — via
 * TEAM_STANCE_TO_STRATEGY below, the client mirror of
 * modules.team_stance.team_strategy_for_stance — drives the real age-curve
 * valuation math (modules.trade_hub_engine.apply_strategy_age_curve) GM
 * Stance's own separate, now-retired storage used to drive. GM Stance's
 * five states are coarser-grained than these three, so "fringe_contender"
 * and "tank" are no longer independently reachable — see the backend
 * mapping's docstring for the full rationale.
 */
export type TeamStance = 'rebuilding' | 'competing' | 'balanced';

export const TEAM_STANCE_OPTIONS: Array<{ value: TeamStance; label: string; description: string }> = [
  { value: 'rebuilding', label: 'Rebuilding', description: 'Younger players and draft picks first' },
  { value: 'competing', label: 'Competing', description: 'Prioritize immediate roster impact' },
  { value: 'balanced', label: 'Balanced', description: 'Keep both current value and future flexibility' },
];

export interface TeamStanceResponse {
  ok: boolean;
  stance: TeamStance | '';
  options?: TeamStance[];
  /** The real backend-computed value (modules.team_stance.team_strategy_for_stance)
   * — prefer this over deriving it client-side when it's present (older API
   * builds may omit it on the POST response). */
  strategy?: TeamStrategy;
}

// Client mirror of modules.team_stance.team_strategy_for_stance's mapping
// table (modules/team_stance.py's `_STANCE_TO_TEAM_STRATEGY`), kept ONLY for
// GmStanceContext.setStance's genuine optimistic local update — the UI must
// reflect the new strategy immediately, before api.setTeamStance's request
// round-trips (see GmStanceContext.tsx). Every other call site should prefer
// the real `strategy` field the backend's GET/POST /team-stance and GET
// /gm-stance responses already compute and return (TeamStanceResponse.strategy
// / GmStanceResponse.strategy) instead of deriving it here.
//
// This exact table is asserted, key-for-key, against
// modules.team_stance._STANCE_TO_TEAM_STRATEGY by
// tests/test_team_stance.py::test_stance_to_strategy_mapping_matches_the_mobile_client_mirror
// — if that Python test ever fails, this table (and DEFAULT_TEAM_STRATEGY
// below) must be updated to match the real backend mapping.
export const TEAM_STANCE_TO_STRATEGY: Record<TeamStance, TeamStrategy> = {
  competing: 'contender',
  balanced: 'retool',
  rebuilding: 'rebuild',
};
export const DEFAULT_TEAM_STRATEGY: TeamStrategy = 'retool';

export function teamStrategyForStance(stance: TeamStance | ''): TeamStrategy {
  return stance ? TEAM_STANCE_TO_STRATEGY[stance] : DEFAULT_TEAM_STRATEGY;
}

/**
 * GM Plan — a season-arc roadmap layer, additive on top of the Dashboard's
 * one-off "Next Move" tile. Conditioned on the declared Team Situation
 * stance above (NOT the separate GM Stance/team-strategy system). Every
 * item in a focus area traces to an already-computed signal server-side
 * (a real trade idea, a real rank) — see modules.gm_plan on the backend.
 */
export type GmPlanSeasonPhase =
  | 'early_season'
  | 'trade_deadline_approach'
  | 'post_deadline'
  | 'playoff_push'
  | 'season_over'
  | 'offseason_adjacent';

export type GmPlanFocusStatus = 'signal_found' | 'no_signal';

export interface GmPlanRankItem {
  label: string;
  rank: number;
  total_teams: number | null;
  tied: boolean;
  source: string;
  relative_weak_spot?: boolean;
}

export interface GmPlanRecordItem {
  label: 'Record';
  wins: number | null;
  losses: number | null;
  ties: number | null;
  source: string;
}

// Same already-cached rest-of-season Monte Carlo simulation the standalone
// Playoff Odds screen renders (see PlayoffOddsTeam) — looked up for the
// caller's own roster and surfaced as a "Where You Stand" fact. Omitted
// entirely (not sent) when that simulation isn't ready yet for this league.
export interface GmPlanPlayoffOddsItem {
  label: 'Playoff Odds';
  playoff_probability: number;
  median_seed: number | null;
  clinched: boolean;
  eliminated: boolean;
  source: string;
}

export interface GmPlanTradeItem {
  /** Same give/get asset dicts Trade Hub cards carry (empty when the idea had no detail). */
  send_assets?: PresentationAsset[];
  receive_assets?: PresentationAsset[];
  trade_gain?: number | null;
  partner_team_name: string;
  my_player: string;
  their_player: string;
  /** Real player identity for both sides of the exchange (modules.gm_plan's
   * data-contract fix — previously only display-name strings reached here).
   * May be '' when the underlying asset is a draft pick, not a player. */
  my_player_id: string;
  their_player_id: string;
  /** The receive-side player's injury tag (modules.rankings.injury_display_label
   * — same vocabulary GmTarget.injury_display already uses), '' when healthy
   * or unknown. Never fabricated. */
  their_player_injury_display: string;
  rationale: string;
  trade_confidence_label: string;
  priority: number | null;
  source: string;
}

export interface GmPlanInjuryItem {
  label: 'Injury Exposure';
  /** modules.rankings.summarize_team_injuries' injury_impact_flag (falls
   * back to health_flag) — the same vocabulary the Dashboard's Team
   * Snapshot health_flag already uses. */
  health_flag: string;
  injured_starters: number;
  /** Active/starting positions with a significant injury and no healthy
   * bench cover (modules.trade_analyzer_fit.roster_injury_context's
   * injury_need_positions) — the exact gap the connectivity audit flagged
   * GM Plan as missing. */
  injury_need_positions: string[];
  injured_players: GmPlanInjuredPlayer[];
  summary: string;
  source: string;
}

/** One injured player driving injury_need_positions (modules.rankings.summarize_team_injuries' top_injury_impact_players). */
export interface GmPlanInjuredPlayer {
  asset_type: 'player';
  player_id: string;
  name: string;
  position: string;
  team: string;
  injury_status: string;
  player_tier: string;
}

/** One Team Outlook fact (modules.gm_plan_outlook, handshake item 7): a headline,
 * the reasons behind it, and the players it is about (for avatars). */
export interface GmPlanOutlookPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
}

export interface GmPlanOutlookItem {
  outlook_topic: string;
  label: string;
  headline: string;
  why: string[];
  players: GmPlanOutlookPlayer[];
  tone: 'success' | 'muted' | 'accent';
}

export type GmPlanFocusItem =
  | GmPlanRankItem
  | GmPlanRecordItem
  | GmPlanPlayoffOddsItem
  | GmPlanTradeItem
  | GmPlanInjuryItem
  | GmPlanOutlookItem;

export interface GmPlanFocusArea {
  key: 'standing' | 'trade_opportunities' | 'roster_construction' | 'team_outlook';
  title: string;
  framing?: string;
  status: GmPlanFocusStatus;
  items: GmPlanFocusItem[];
  watch_for: string;
}

export interface GmPlanResponse {
  ok: boolean;
  quiet: boolean;
  reason: string;
  season_phase?: GmPlanSeasonPhase;
  season_phase_label?: string;
  team_stance?: TeamStance | '';
  team_stance_label?: string;
  headline?: string;
  focus_areas: GmPlanFocusArea[];
  trade_window?: TradeWindow;
  /** Free callers get quiet: true with is_premium: false (GM Plan is Premium). */
  is_premium?: boolean;
  upsell?: { title?: string; body?: string; cta?: string } | null;
}

export interface TradeCounterAction {
  action: 'remove_from_send' | 'add_to_receive';
  player_id: string;
  asset_type: string;
  label: string;
}

/** GET /v1/community/trades: the anonymized "craziest trades this week" feed (same shape as web-next's CommunityTradesResponse). Never carries a user or league id. */
export interface CommunityTradeAsset {
  name: string;
  position: string;
  player_id?: string;
  value_score?: number | null;
}

export interface CommunityTradeItem {
  id: string;
  send: CommunityTradeAsset[];
  receive: CommunityTradeAsset[];
  verdict: 'worked_out' | 'didnt_pan_out';
  verdict_label: string;
  confidence: 'high';
  production: { net_points_ppr: number; avg_net_per_week: number; weeks_counted: number; basis?: string; scoring?: string } | null;
  value: { sent_delta_pct: number; received_delta_pct: number; net_delta_pct: number } | null;
  occurred_at: string | null;
  /** Emoji -> count. Only emoji present in reaction_emoji ever appear here. */
  reactions: Record<string, number>;
  /** Which of reaction_emoji the signed-in viewer has reacted with. */
  my_reactions: string[];
}

export interface CommunityTradesResponse {
  ok: boolean;
  trades: CommunityTradeItem[];
  /** The fixed reaction set to render as tappable buttons. */
  reaction_emoji: string[];
}

/** Opt-in shared trade (GET /v1/community/shared-trades). No user id. */
export interface SharedCommunityTrade {
  id: string;
  display_name: string;
  send: SharedCommunityTradeAsset[];
  receive: SharedCommunityTradeAsset[];
  grade: string;
  band: string;
  why: string;
  created_at: string | null;
  mine: boolean;
  /** Emoji -> count (reactions_available only). Never who reacted. */
  reactions: Record<string, number>;
  /** Which of reaction_emoji the SIGNED-IN viewer has used on this trade. */
  my_reactions: string[];
}

export interface SharedCommunityTradeAsset {
  asset_type: 'player' | 'pick';
  name: string;
  position?: string;
  player_id?: string;
  /** Current NFL team abbreviation when known. */
  team?: string;
}

/** modules/trade_posture.py: who the verdict thinks the user's team is. */
export interface TradePosture {
  key: "contender" | "fringe_contender" | "retool" | "rebuild" | "tank";
  group: "contender" | "retool" | "rebuild";
  label: string;
  /** declared = Team Situation; auto = roster strength + record + age; client = default lens. */
  source: "declared" | "auto" | "client";
  confidence: number;
  confidence_label: "high" | "medium" | "low";
  rank: number | null;
  league_size: number | null;
  record: string;
  standing: string;
  /** One line: where this posture came from. */
  why: string;
}

/** The posture's competitive-window and direction terms, in trade-score units. */
export interface TradePostureAssessment {
  available: boolean;
  window_term: number;
  direction_term: number;
  present_term: number;
  adjustment: number;
  wins_delta: number;
  lineup_points: number;
  lineup_share: number;
  lineup_costly: boolean;
  direction: "toward_present" | "toward_future" | "neutral";
  direction_misaligned: boolean;
}

/** available=false: storage not set up, hide the feed and the toggle. */
export interface SharedCommunityTradesResponse {
  ok: boolean;
  available: boolean;
  trades: SharedCommunityTrade[];
  /** false until the reactions storage exists: show no reaction buttons then. */
  reactions_available?: boolean;
  reaction_emoji?: string[];
}

export interface TradeVerdict {
  band: string;
  ui_verdict: 'ACCEPT' | 'LEAN ACCEPT' | 'DECLINE' | 'COUNTER' | 'FAIR' | 'IDEA';
  confidence: string;
  rationale: string;
  value_summary: string;
  roster_summary: string;
  strategy_summary: string;
  risk_summary: string;
  counter_guidance: string;
  fit_total: number;
  value_delta: number;
  // 'idea' is Trade Hub's own tone — a suggested idea nobody has proposed
  // or acted on yet, as opposed to Trade Analyzer's real accept/decline/
  // counter verdict on a trade the caller is actually considering. Never
  // map a Trade Hub idea onto accept/decline: nothing has been accepted
  // or declined, and the share card's headline says so directly.
  tone: 'accept' | 'counter' | 'decline' | 'fair' | 'idea';
  counter_action?: TradeCounterAction | null;
  // This-week lineup holes from the evaluator (modules/trade_lineup_impact.py);
  // 'critical' = leaves a starting position with no startable player.
  lineup_warnings?: TradeLineupWarning[];
  // Heading for `rationale` that matches the verdict direction.
  rationale_label?: string;
  // The one number the verdict, confidence, risk text and counters derive
  // from (value balance + posture + expected lineup points). Equals
  // value_delta when no lineup model ran (offseason).
  trade_score?: number;
  // P(the direction of trade_score is right), 50-100.
  confidence_pct?: number | null;
  lineup_model?: TradeLineupModel | null;
  /** Additive: absent on older servers. */
  posture?: TradePosture | null;
  /** One sentence naming the posture and the trade-off ("You're a contender (#2 of 12, 4-2): this costs ~90 lineup points..."). */
  posture_note?: string;
  posture_assessment?: TradePostureAssessment | null;
  /** Structured caution tags (modules/trade_cautions.py); numbers are never changed by one. */
  cautions?: TradeCaution[];
  /** Estimated timing and priced-in cost for each injured asset in the package (modules/trade_analyzer_fit.py `injury_lines`). Additive; empty when nobody is hurt. */
  injury_lines?: TradeInjuryLine[];
  /** How the one score is built: Market + Injury + Roster fit = total (modules/trade_analyzer_fit.py `build_score_breakdown`). Additive; absent on older servers. */
  score_breakdown?: { market: number; injury: number; fit: number; total: number } | null;
  // Real counter packages (modules/trade_offer_analyzer.py), verbatim.
  alternate_packages?: TradeAlternatePackage[];
  // Outcome of the counter search; 'none' = nothing better exists.
  counter_search?: { status: 'found' | 'none' | 'error'; message: string };
}

export interface TradeAlternatePackage {
  label: string;
  send_assets: PresentationAsset[];
  receive_assets: PresentationAsset[];
  band: string;
  ui_verdict: string;
  value_delta: number;
  why?: string;
  // false = closer than the original offer but still not Fair.
  clears_bar?: boolean;
  trade_score?: number;
  lineup_points_delta?: number | null;
}

/** One injured asset the verdict priced: weeks out (a low-high range when unconfirmed), listed vs healthy value and the availability cost. */
export interface TradeInjuryLine {
  player_id: string;
  name: string;
  side: "send" | "receive" | string;
  status: string;
  estimated_weeks_out: number | null;
  estimated_weeks_low: number | null;
  estimated_weeks_high: number | null;
  season_ending: boolean;
  unconfirmed: boolean;
  basis?: string;
  listed_value: number;
  healthy_value: number;
  availability_cost: number;
}

// modules/trade_lineup_model.py's `lineup_model` block, verbatim. Additive:
// absent in the offseason and for older servers. All numbers are expected
// lineup points over the remaining weeks, never a promise.
export interface TradeLineupModel {
  trade_score: number;
  confidence_pct: number;
  confidence_label: string;
  explanation: string;
  posture: string;
  weights: { now: number; future: number };
  weeks: { first: number; last: number; count: number };
  points: {
    ros_before: number;
    ros_after: number;
    ros_delta: number;
    per_week_delta: number;
    this_week_delta: number;
    future_delta: number;
  };
  worst_position?: string | null;
  pickup?: { player_id: string; name: string; position: string; expected_ppg: number; points_recovered_ros: number } | null;
  waiver_pool_used: boolean;
  uncertainty: { sigma_points: number; estimate_sigma_points: number };
  win_now_delta: number;
  future_delta: number;
}

export interface TradeLineupWarning {
  code: string;
  position: string;
  severity: 'critical' | 'warn';
  headline: string;
  detail: string;
}

export type TradeAnalyzerReason =
  | ''
  | 'no_sleeper_username_linked'
  | 'sleeper_user_not_found'
  | 'not_a_member_of_league'
  | 'no_player_data'
  | 'empty_roster'
  | 'assets_not_found'
  | 'assets_unresolved'
  | 'fit_unavailable'
  | 'weekly_limit_reached';

export interface TradeAnalyzerResponse {
  ok: true;
  verdict: TradeVerdict | null;
  reason: TradeAnalyzerReason;
  /** Non-empty once the league's trade deadline has passed — the analyzer
   * stays usable for offseason planning, this just says so. */
  planning_note?: string;
  /** Present with reason weekly_limit_reached: the Free allowance and when it resets. */
  limit?: { limit: number; window: string; resets_at: string } | null;
  trade_window?: TradeWindow;
  /** What this verdict assumed (format, lens, posture, basis, injury timing). */
  assumptions?: VerdictAssumptions;
  /** Set when the trade would overfill the roster; the verdict already includes the cuts. */
  roster_overflow?: RosterOverflow | null;
  /** Pro only, display-only: role-change lines for the players in this package (absent for Free). */
  role_notes?: string[];
  /** Free only: the package has a role note, but its text is Pro (the client shows one small locked row). */
  role_notes_locked?: boolean;
  /** With reason assets_unresolved: which requested players or picks could not be found (player ids and pick ids as sent). */
  assets?: { requested: number; resolved: number; unresolved_ids: string[] };
}

export interface DraftPickAsset {
  pick_id: string;
  label: string | null;
  score: number | null;
  season: number | null;
  round: number | null;
  original_roster_id: string;
  owner_roster_id: string;
  original_team_name: string | null;
  owner_team_name: string | null;
  pick_tier: string | null;
  projected_pick_range: string | null;
  /** Valuation breakdown, forwarded verbatim from the server's own pick
   * model (modules/trade_ideas._pick_value_components) — Pick Detail renders
   * these as-is and never re-derives or approximates a value client-side.
   * Optional because an older API build predates them. */
  tier_bucket?: string | null;
  base_score?: number | null;
  /** Draft years beyond the next class — 0 for this year's and next year's
   * picks, then 1, 2, ... The "harder the further out" axis. */
  years_out?: number | null;
  /** 0.88 ** years_out. */
  future_discount?: number | null;
  team_modifier?: number | null;
  format_multiplier?: number | null;
  class_strength_multiplier?: number | null;
  prospect_strength_multiplier?: number | null;
  slot_percentile?: number | null;
  projected_slot_percentile?: number | null;
  /** Round-slot distribution (early/mid/late), sums to 1. */
  early_probability?: number | null;
  mid_probability?: number | null;
  late_probability?: number | null;
  /** 0-1 — the probability mass on the most likely slot bucket. Falls as the
   * pick moves further into the future. */
  projection_confidence?: number | null;
  projection_source?: string | null;
  is_current_year_pick?: boolean | null;
}

export interface DraftPicksResponse {
  ok: true;
  picks: DraftPickAsset[];
  reason: string;
}

export type TradeOutcomeAnswer = 'yes' | 'no' | 'didnt_send' | 'still_pending';

export interface TradeOutcomeAssetSummary {
  name: string;
  position: string;
  /** Present only for tracked assets (players, never draft picks) shared
   * after the quiet Trade Outcomes result tracking landed. Absent on older
   * rows and on picks — both simply can't be evaluated by the result sweep. */
  player_id?: string;
  /** The value_score visible on screen at share time, under whichever lens
   * was active — the baseline the later result sweep compares against. */
  value_score?: number | null;
}

export interface TradeOutcomeSummary {
  partner_team_name: string;
  send: TradeOutcomeAssetSummary[];
  receive: TradeOutcomeAssetSummary[];
  value_edge_label: string;
  /** Evaluation lens active at share time (e.g. "Dynasty") — the result
   * sweep re-values under this same lens for an apples-to-apples compare. */
  valuation_lens?: string;
}

export interface PendingTradeOutcome {
  id: string;
  league_id: string;
  partner_team_name: string;
  trade_summary: TradeOutcomeSummary;
  shared_at: string;
}

export interface PendingTradeOutcomesResponse {
  ok: true;
  outcomes: PendingTradeOutcome[];
  /** True when the server could not read the table: the empty list is not an answer. */
  could_not_read?: boolean;
}

/** modules.trade_outcome_results's computed "did it work?" snapshot — only
 * ever present once a real signal exists; `verdict`/`verdict_label` are null
 * whenever status is 'insufficient_data', never a fabricated call. */
export interface TradeOutcomeResultSummary {
  status: 'ready' | 'insufficient_data' | 'waiting';
  reason: string;
  /** Plain words for a 'waiting' result (no games since the trade yet). */
  message?: string;
  verdict: 'worked_out' | 'didnt_pan_out' | 'mixed' | 'neutral' | null;
  verdict_label?: string;
  confidence?: 'low' | 'medium' | 'high';
  days_since_trade: number | null;
  production?: { net_points_ppr: number; avg_net_per_week: number; weeks_counted: number; basis?: string; scoring?: string } | null;
  value?: { sent_delta_pct: number; received_delta_pct: number; net_delta_pct: number } | null;
}


/** Weekly Team Roundup (GET .../roundup): your lineup vs the hindsight-best
 * one for a completed week. Twin of web-next/src/lib/api.ts (keep in sync).
 * `predictability` comes from retroactive point-in-time projections; the
 * response's `method` note says so and clients must show it. */
export type RoundupPredictability = "foreseeable" | "coin_flip" | "unforeseeable";

export interface RoundupPlayer {
  player_id: string | null;
  name: string;
  position: string;
  team: string;
  points: number;
}

export interface RoundupProjection {
  points: number;
  sd: number;
}

export interface RoundupSwap {
  slot: string;
  started: RoundupPlayer;
  benched: RoundupPlayer;
  gain: number;
  predictability: RoundupPredictability;
  edge: number | null;
  reason: string;
  started_projection: RoundupProjection | null;
  benched_projection: RoundupProjection | null;
}

export interface RoundupBenchPlayer {
  player_id: string;
  /** "J. Surname". */
  name: string;
  position: string;
  team: string;
  points: number;
}

/** Card 1: a bench player in the top third of his position in your league that week. */
export interface RoundupDecentBenchItem extends RoundupBenchPlayer {
  rank: number;
  of: number;
  /** "Top 2 of 12 quarterbacks" / "5th among receivers". */
  rank_phrase: string;
}

/** Card 2: a bench player who outscored a starter he could have replaced. */
export interface RoundupBeatStarterItem extends RoundupBenchPlayer {
  margin: number;
  beat: RoundupBenchPlayer & { slot: string; slot_label: string };
}

export interface RoundupBenchHighlights {
  decent: RoundupDecentBenchItem[];
  beat_starter: RoundupBeatStarterItem[];
}

/** Only present on a lost matchup where lost_by < left_on_bench. */
export interface RoundupBenchCallout {
  week: number;
  lost_by: number;
  left_on_bench: number;
  your_score: number;
  opponent_score: number;
  /** Benched players whose swaps would have overturned the loss (may be empty). */
  flip_players: { player_id: string; name: string; position: string; points: number }[];
}

export interface RoundupPositionDistribution {
  count: number;
  median: number;
  top_third_cutoff: number | null;
}

export interface RoundupLineupSlot {
  slot: string;
  actual: RoundupPlayer;
  optimal: RoundupPlayer;
}

export interface WeeklyRoundup {
  week: number;
  actual_points: number;
  optimal_points: number;
  left_on_bench: number;
  foreseeable_points: number;
  /** Empty for Free accounts. */
  lineup: RoundupLineupSlot[];
  /** Free accounts get only the biggest swap; `swaps_total` is the full count. */
  swaps: RoundupSwap[];
  swaps_total?: number;
  unattributed_points: number;
  takeaway: string;
  /** Absent on older backends; the bench cards hide when missing or empty. */
  bench_highlights?: RoundupBenchHighlights;
  bench_callout?: RoundupBenchCallout | null;
  position_week_distribution?: Record<string, RoundupPositionDistribution>;
}

export interface RoundupSeasonWeek {
  week: number;
  actual_points: number;
  optimal_points: number;
  left_on_bench: number;
  foreseeable_points: number;
}

export interface RoundupSeasonTally {
  weeks_reviewed: number;
  total_left_on_bench: number;
  avg_left_on_bench: number;
  foreseeable_points: number;
  foreseeable_share: number;
  weeks: RoundupSeasonWeek[];
  summary: string;
}

export interface RoundupResponse {
  ok: boolean;
  /** "" when ready; otherwise no_completed_week, no_matchup_data, unsupported_platform, or a roster-resolution reason. */
  reason: string;
  max_completed_week: number;
  week: number;
  roundup: WeeklyRoundup | null;
  /** Pro only. */
  season: RoundupSeasonTally | null;
  method: string;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
}

/** In-app twin of the weekly roundup push, on the Alerts feed. */
export interface RoundupNotice {
  week: number;
  title: string;
  body: string;
}

/** One answered (non-pending) shared trade — powers the mobile Trade
 * History screen (More > Trade History), pull-based only. */
export interface PastTradeOutcome {
  id: string;
  league_id: string;
  partner_team_name: string;
  trade_summary: TradeOutcomeSummary;
  outcome: 'yes' | 'no' | 'didnt_send';
  shared_at: string;
  outcome_recorded_at: string | null;
  result_summary: TradeOutcomeResultSummary | null;
  result_computed_at: string | null;
}

/** Decision Memory depth: mirrors modules/decision_log.py build_track_record. */
export type TrackReliability = "too_early" | "early" | "solid";

export interface TrackHitSummary {
  n: number;
  right: number;
  wrong: number;
  even: number;
  hit_rate: number | null;
  mean_edge_pts: number | null;
  reliability: TrackReliability;
}

export interface TrackRecordResponse {
  ok: boolean;
  is_pro: boolean;
  /** True when the server could not read the trades or decisions behind this record: the numbers are not an answer. */
  could_not_read?: boolean;
  basic: {
    trades_confirmed: number;
    trades_graded: number;
    worked_out: number;
    didnt_pan_out: number;
    even: number;
    net_points_total: number;
    reliability: TrackReliability;
  };
  advanced: null | {
    advice: TrackHitSummary;
    own_calls: TrackHitSummary;
    followed: TrackHitSummary;
    skipped: TrackHitSummary;
    compare: { verdict: "too_early" | "within_noise" | "advice_ahead" | "own_ahead"; diff_pts?: number };
    calibration: Record<"low" | "medium" | "high", TrackHitSummary & { supported: boolean }>;
    by_kind: Record<string, TrackHitSummary>;
    caveat: string;
  };
}

export interface RecordDecisionBody {
  kind: "trade_idea" | "waiver_add" | "start_sit" | "stance";
  rec_key: string;
  league_id?: string;
  /** Omit for a "shown" ping; it never downgrades a row already acted on. */
  action?: "accepted" | "ignored" | "opposite";
  confidence?: string;
  recommended_ids?: string[];
  alternative_ids?: string[];
  label?: string;
  names?: string[];
}

export interface TradeOutcomeHistoryResponse {
  ok: true;
  outcomes: PastTradeOutcome[];
  /** True when the server could not read the table: the empty list is not an answer. */
  could_not_read?: boolean;
  /** Older trades remain: ask again with `next_offset`. */
  has_more?: boolean;
  next_offset?: number | null;
}

export interface RecapTradeAsset {
  kind: 'player' | 'pick';
  name: string;
  player_id?: string;
  position?: string;
  team?: string;
  label?: string;
  season?: string;
  round?: number;
}

export interface RecapTradeSide {
  team_name: string;
  roster_id: string;
  assets: RecapTradeAsset[];
}

export interface RecapValueLens {
  lens: string;
  label: string;
  note: string;
}

// League History (transaction grades) and season Storylines: mirrors web-next/src/lib/api.ts (GET .../history, GET .../storylines).
export interface HistoryAsset {
  kind: 'player' | 'pick';
  player_id: string;
  name: string;
  position: string;
  team: string;
  label: string;
  known: boolean;
  season?: string;
  round?: number | null;
}

export interface HistorySide {
  roster_id: string;
  team_name: string;
  owner_handle: string;
  avatar_url: string;
  receives: HistoryAsset[];
  drops: HistoryAsset[];
  faab_spent: number | null;
  faab_received: number | null;
}

/** Retrospective grade — modules.transaction_grades.grade_transaction's
 * output, verbatim (grade_trade for `kind === 'trade'`, grade_waiver
 * otherwise). No scoring math on this side; this type only names the
 * fields transaction_grades_ui.py's HTML renderers already read. */
export interface HistoryGradeSide {
  team: string;
  letter: string;
  tone: string;
  confidence: string;
  why: string;
  watch?: string;
}

export interface HistoryGrade {
  kind: string;
  pending: boolean;
  partial_evidence?: boolean;
  provisional?: boolean;
  sides?: HistoryGradeSide[];
  // Waiver/free-agent shape — flat, not a `sides[]` list.
  player?: string;
  team?: string;
  letter?: string;
  tone?: string;
  confidence?: string;
  why?: string;
  watch?: string;
  grade_model_label?: string;
}

export interface HistoryTransaction {
  transaction_id: string;
  season: string;
  league_id: string;
  week: number;
  timestamp: number;
  type: 'trade' | 'waiver' | 'free_agent';
  draft_picks: HistoryAsset[];
  sides: HistorySide[];
  grade: HistoryGrade | null;
}

export interface HistorySeason {
  league_id: string;
  season: string;
  name: string;
}

export type HistoryReason = '' | 'no_history';

export interface HistoryResponse {
  ok: boolean;
  seasons: HistorySeason[];
  selected_league_id: string;
  transactions: HistoryTransaction[];
  reason: HistoryReason;
}

export interface StorylineTeam {
  roster_id: string;
  team_name: string;
  owner_handle: string;
  avatar_url: string;
}

export interface StorylineLeader extends StorylineTeam {
  metric: number;
  tied: boolean;
  breakdown?: { trade: number; waiver: number; free_agent: number };
}

export interface StorylineLargestTrade {
  transaction_id: string;
  week: number;
  timestamp: number;
  when: string;
  teams: StorylineTeam[];
  players: number;
  picks: number;
  assets: number;
}

export interface StorylineBiggestFaab extends StorylineTeam {
  amount: number;
  transaction_id: string;
  week: number;
  timestamp: number;
  when: string;
  player: HistoryAsset | Record<string, never>;
}

export interface StorylineBusiestWeek {
  week: number;
  count: number;
}

export interface StorylineMostTradedPlayer {
  count: number;
  player: HistoryAsset;
}

export interface LeagueStorylinesReport {
  season: string;
  transaction_count: number;
  most_active: StorylineLeader | null;
  trade_market_leader: StorylineLeader | null;
  most_picks_acquired: StorylineLeader | null;
  roster_turnover: StorylineLeader | null;
  largest_trade: StorylineLargestTrade | null;
  biggest_faab: StorylineBiggestFaab | null;
  quietest: StorylineLeader | null;
  busiest_week: StorylineBusiestWeek | null;
  most_traded_player: StorylineMostTradedPlayer | null;
}

export interface StorylinesResponse {
  ok: boolean;
  storylines: LeagueStorylinesReport | null;
  reason: string;
}


export interface RecapStory {
  story_type: string;
  title: string;
  summary: string;
  glyph: string;
  primary_team: string;
  secondary_team: string;
  // Roster ids the story centers on, when available (empty string when not
  // applicable — modules/league_recaps.py's `_roster_id_str` convention).
  // Used to make story cards tappable through to TeamRoster.
  primary_roster_id: string;
  secondary_roster_id: string;
  players: string[];
  metric_label: string;
  metric_value: string;
  history_week: number;
  confidence: string;
  source_event_ids?: string[];
  // Trade stories only (modules/league_recaps.py's _trade_story extra):
  // full, untruncated asset lists (with player_id) for the tap-through
  // trade detail view, plus the value-lens summary shown alongside it.
  left_assets?: RecapTradeAsset[];
  right_assets?: RecapTradeAsset[];
  // Every participating team (3+ team trades carry all of them).
  team_count?: number;
  sides?: RecapTradeSide[];
  value_lenses?: RecapValueLens[];
  editorial_label?: string;
  historical_value_available?: boolean;
  // Matchup stories: the recorded final scores.
  winner_points?: number;
  loser_points?: number;
  // Waiver stories: the added player (player_id, position, team), when recorded.
  player_assets?: RecapTradeAsset[];
}

export interface WeeklyRecap {
  recap_id: string;
  league_id: string;
  season: string;
  week: number;
  headline: string;
  stories: RecapStory[];
  incomplete: boolean;
  empty_reason: string;
}

export interface RecapResponse {
  ok: true;
  recap: WeeklyRecap | null;
  reason: '' | 'no_completed_week';
  max_completed_week: number;
  // Present when requested with `me`: the signed-in user's roster id ('' when unresolved).
  my_roster_id?: string;
}

export interface QuickViewStatItem {
  label: string;
  value: string;
  note: string;
  tone: string;
  /** Percentile rank (1-100) of this stat within the player's position group,
   * or null when the backend had too small an eligible pool to rank against
   * (see player_quick_view.PERCENTILE_MIN_POOL). */
  percentile?: number | null;
}

export interface QuickViewSeason {
  season: number | null;
  season_type: string;
  games: number | null;
  complete: boolean | null;
  label: string;
  key_stats: QuickViewStatItem[];
  fantasy: QuickViewStatItem[];
  efficiency: QuickViewStatItem[];
  usage: QuickViewStatItem[];
}

export interface QuickViewStats {
  seasons: QuickViewSeason[];
  college: QuickViewStatItem[];
  college_available: boolean;
  career_totals_available: boolean;
  position: string;
  /** 0-99 headline rating, NBA 2K "OVR" style: the player's value_score
   * percentile inside their position group, re-expressed on the scale
   * people read at a glance. Null when the position pool was too thin to
   * rank against — the same gate the per-stat percentiles use
   * (player_quick_view.PERCENTILE_MIN_POOL), so nothing renders rather than
   * a made-up number. */
  overall_rating: number | null;
  /** This position's dynasty prime-age window (derived from the same age
   * curve that already discounts every player's value — not a separately
   * invented projection) plus where this player's current age sits
   * relative to it. Null for an unrecognized position or missing age. */
  prime_window: { start_age: number; end_age: number; status: 'before' | 'in' | 'after' } | null;
}

export interface QuickViewBio {
  years_in_league: string;
  draft_capital: string;
  college: string;
  height: string;
  weight: string;
  bye_week: string;
  contract_status: string;
  /** years_exp === 0 (backend definition); see rookieBadge(). */
  is_rookie?: boolean;
}

/**
 * The weekly-usage recency read the backend already computes for every
 * player (modules/rankings.py: compute_recency_features) and blends into
 * opportunity. The server decides whether it is trustworthy enough to show
 * at all — 4+ usable games and a >= 5% move — so the client never
 * re-derives or re-gates it: a non-null value is safe to render as-is, and
 * null simply means "no trend worth stating".
 *
 * `trend_pct` is signed (+18 / -12); `magnitude_pct` is the same number
 * unsigned, for copy that already carries the direction in words.
 */
export interface UsageTrend {
  direction: 'up' | 'down';
  trend: number;
  trend_pct: number;
  magnitude_pct: number;
  confidence: number;
  confidence_key: 'high' | 'moderate';
  confidence_label: string;
  sample_n: number;
  window: number;
  usage_rate: number | null;
  baseline_rate: number | null;
  arrow: string;
  tone: 'positive' | 'negative';
  label: string;
  summary: string;
  detail: string;
}

/** One rolling usage metric from modules/usage_trends.py (same payload web renders). Shares are
 * fractions of 1; count metrics are per-game averages. `direction` is decided server-side. */
export interface UsageMetric {
  key: string;
  label: string;
  unit: 'pct' | 'count';
  source: 'sleeper' | 'nflverse';
  /** Pro only: the server omits the windows, delta and direction for Free (see UsageProfile.gated). */
  last4?: number | null;
  last8?: number | null;
  prior?: number | null;
  season: number | null;
  delta_last4_vs_prior?: number | null;
  direction?: 'up' | 'down' | 'flat' | 'unknown';
  games_with_data: number;
  season_total?: number;
  last4_total?: number | null;
  /** Percentile explorer stat key; present on the five pool metrics. */
  explorer_key?: string;
  /** Season-average percentile vs the position pool (omitted when the pool is too thin). */
  percentile?: number | null;
  percentile_note?: string | null;
}

export interface UsageFlag {
  key: 'role_expanding' | 'role_shrinking' | 'positive_regression' | 'unsustainable' | 'injury_affected';
  label: string;
  tone: 'positive' | 'negative' | 'neutral';
  explanation: string;
  evidence_metrics: string[];
}

/** Server-side Pro gate marker (modules/usage_trends.py PRO_GATE): what Pro unlocks, static copy. */
export interface UsageGate {
  gated: true;
  required: 'pro';
  unlocks: string[];
  upsell: { title: string; body: string; cta?: string };
}

export interface UsageProfile {
  status: 'ok' | 'building_sample' | 'low_usage' | 'no_data' | 'not_covered' | 'unavailable' | 'free' | 'pro_required';
  /** True for a Free caller: only Sleeper-basic season usage is present; advanced usage is withheld server-side. */
  gated?: boolean;
  gating?: UsageGate;
  status_note?: string | null;
  /** Injury-affected games left out of the windows (modules/usage_trends.py); absent without injury records. */
  injury?: { affected_weeks: Record<string, string>; excluded_games: number; healthy_games: number; unknown_weeks: number[]; sources: string[] } | null;
  reason?: string;
  season?: number;
  games_played?: number;
  metrics: UsageMetric[];
  flags: UsageFlag[];
  headline?: string | null;
  advanced?: { available: boolean; reason?: string | null; through_week?: number | null; as_of?: string | null };
  not_available?: Array<{ key: string; label: string; reason: string }>;
  attribution?: { text: string; url: string; license: string };
}

export interface QuickViewModel {
  market_score: number | null;
  opportunity_score: number | null;
  scarcity_score: number | null;
  role_score: number | null;
  age_score: number | null;
  age_score_label: string;
  opportunity_confidence: number | null;
  workload_trend: string | null;
  usage_trend: UsageTrend | null;
  // Rolling last-4/last-8 usage and role flags (modules/usage_trends.py); same field web carries.
  usage_profile?: UsageProfile | null;
  // Plain-language depth-chart move since the last players.db refresh
  // (modules.depth_chart_history); null when no prior snapshot or too small.
  // Same field web's quick-view response carries.
  depth_chart_note?: string | null;
  // One real sentence naming this player's strongest/weakest composite
  // value-score inputs (percentile-based, see modules.player_quick_view.
  // decision_fit_narrative) — null when the position pool is too thin to
  // support a meaningful comparison.
  decision_fit_narrative: string | null;
  // Market/Opportunity/Scarcity/Role, each re-expressed on the same 0-99
  // "OVR ring" scale via modules.player_quick_view.sub_ratings — a
  // position-relative percentile run through the exact same
  // _overall_rating_from_percentile curve the headline overall_rating uses.
  // Null under the same thin-pool gate as every other percentile here.
  market_rating: number | null;
  opportunity_rating: number | null;
  scarcity_rating: number | null;
  role_rating: number | null;
  // Durability: injury_multiplier * non_injury_risk_multiplier scaled
  // directly onto the 0-99 range — not position-ranked (see sub_ratings'
  // docstring for why). Null only when neither multiplier is present.
  durability_rating: number | null;
}

export interface WeeklyStatPoint {
  week: number;
  fantasy_points_ppr: number | null;
  snap_share: number | null;
}

export interface WeeklyStatsResponse {
  ok: true;
  /** False when the server could not load that season's stats (a load failure, not "no games"). Absent on older servers. */
  stats_available?: boolean;
  season: number;
  weeks: WeeklyStatPoint[];
  /** Weeks the provider lists the player for but he did not appear in (healthy scratch / out). Absent on older servers. */
  inactive_weeks?: number[];
  /** The player's team bye (current season only). */
  bye_week?: number | null;
  /** Current NFL week (current season only): the chart axis runs to here. */
  through_week?: number | null;
}

export interface CareerKeyStat {
  label: string;
  value: string;
}

export interface CareerSeason {
  season: number;
  age: number | null;
  games: number | null;
  current_season: boolean;
  key_stats: CareerKeyStat[];
}

export interface CareerResponse {
  ok: true;
  seasons: CareerSeason[];
}

/**
 * One real NFL game for this player's team — opponent, home/away, and the
 * published Vegas market's own spread/total (see modules.nfl_schedule's
 * docstring). spread_line is from this team's own perspective (negative =
 * this team favored). Context only: never a scoring input anywhere in the
 * app, and both line fields are null once the market hasn't published that
 * far out yet — never estimated client-side.
 */
/**
 * A single-week fantasy-point projection from
 * modules.player_projections.project_player_week — the first real per-game
 * projection feed in this app (distinct from the season-long value/
 * opportunity score used everywhere else). `status` drives rendering:
 * anything other than `"ok"` means "no projection" and every numeric field
 * is null — never a fabricated number. Honest statuses: `"bye_week"`,
 * `"no_opponent"` / `"no_schedule_data"`, `"insufficient_player_data"`,
 * `"unsupported_position"` (K/DEF/IDP — no defense-by-position signal
 * exists for them), `"unknown_player"` / `"no_team"`.
 */
/** Why a projection is what it is with respect to weather (modules.game_weather).
 * Present for an upcoming game inside the forecast window; absent means show nothing. */
export type WeatherStatus = 'outdoor' | 'retractable' | 'dome' | 'unavailable' | 'loading';

export interface PlayerWeekWeather {
  status: WeatherStatus;
  /** Ready-to-show status text, e.g. "Weather: heavy rain, 18 mph wind (outdoor) \u2192 passing outlook \u22126%",
   * "Dome: no weather effect", "Weather unavailable: no adjustment". */
  label: string;
  applied: boolean;
  multiplier: number;
  /** Short reason, e.g. "Heavy rain forecast: passing outlook lowered"; null when nothing was applied. */
  reason: string | null;
  forecast: {
    source: string;
    wind_mph: number;
    gust_mph: number | null;
    precip_mm: number;
    precip_prob_pct: number | null;
    temp_f: number;
    label: string;
  } | null;
  points_before?: number | null;
}

/** The weather status behind one start/sit move, per player. */
export interface MatchupWeatherNote {
  role: 'start' | 'over';
  player: string | null;
  status: WeatherStatus | null;
  applied: boolean;
  label: string;
  reason: string | null;
}

export interface PlayerWeekProjection {
  status:
    | 'ok'
    | 'bye_week'
    | 'no_opponent'
    | 'no_schedule_data'
    | 'insufficient_player_data'
    | 'unsupported_position'
    | 'unknown_player'
    | 'no_team';
  point_estimate: number | null;
  /** Mean-calibrated twin of point_estimate: what team totals and the win probability sum. */
  mean_estimate?: number | null;
  low: number | null;
  high: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  opponent: string | null;
  /** Forecast weather and its adjustment; absent when no forecast is available. */
  weather?: PlayerWeekWeather | null;
  /** Present only when his chance to play really lowered the estimate (Questionable, Doubtful); absent otherwise. */
  availability?: { applied: boolean; chance: number; label: string | null } | null;
}

export interface ScheduleWeek {
  week: number;
  opponent: string | null;
  is_home: boolean | null;
  spread_line: number | null;
  total_line: number | null;
  played: boolean;
  team_score: number | null;
  opponent_score: number | null;
  bye: boolean;
  /** Real points-allowed-based defense strength for this opponent — never
   * a scoring input, display only. Null when that team has no completed
   * games yet to rank it by. */
  opponent_defense_tier: 'tough' | 'average' | 'weak' | null;
  /** This week's per-game projection — null for an already-played week (the
   * final score above already answers it) or a bye (nothing to project).
   * See `PlayerWeekProjection`. */
  projection: PlayerWeekProjection | null;
}

export interface ScheduleResponse {
  ok: true;
  team: string | null;
  season?: number;
  /** "current" (this or the coming season), "finished" (last season, the next is not out), "not_published". */
  season_state?: "current" | "finished" | "not_published";
  /** The season in words, e.g. "2026 season (finished)". */
  heading?: string;
  /** Plain line under the heading, e.g. "The 2027 schedule is not out yet." Empty when there is nothing to add. */
  notice?: string;
  /** Only when a league was named: "league" when the projections are in its scoring, "ppr" when its scoring could not be read. */
  scoring?: "league" | "ppr";
  weeks: ScheduleWeek[];
}

export interface QuickViewResponse {
  ok: true;
  adp?: QuickViewAdp | null;
  /** Points per game in the league the pop-up was opened from; null or missing = show the PPR number. */
  league_ppg?: number | null;
  stats: QuickViewStats | null;
  bio: QuickViewBio | null;
  model: QuickViewModel | null;
  /** Server-resolved identity (valued row, else Sleeper's directory). */
  identity?: QuickViewIdentity | null;
  reason: '' | 'not_found';
}

/** Present only when the player's status is not healthy; every field is what
 * the data carries (return_note is the honest "No return date reported"). */
export interface PlayerAvailability {
  status: string;
  label: string;
  severity: 'out' | 'doubt' | 'question' | 'other';
  unavailable: boolean;
  body_part: string | null;
  report: string | null;
  return_note: string;
}

export type { DepthChartData, DepthChartEntry, InjuryRecordData, InjurySeasonSnapshots, InjurySnapshotWeek } from './playerDepthInjury';

export interface PlayerNewsResponse {
  ok: true;
  items: NewsItem[];
  /** Most recent injury item (<=30d) from the full matched pool, or null.
   * A headline to read, never proof of cause. */
  injury_item: NewsItem | null;
  /** Pagination (absent on an older server). */
  total?: number;
  has_more?: boolean;
  next_offset?: number | null;
  /** Feed cache state; "warming_up"/"stale" explains an empty or thin list. */
  status?: NewsFeedStatus;
}

export interface QuickViewIdentity {
  availability?: PlayerAvailability | null;
  player_id: string;
  name: string;
  team: string | null;
  position: string | null;
  age: number | null;
  status: string | null;
  value_score: number | null;
  overall_rating: number | null;
  value_note: string;
  /** Team bye week for the current season; null for a free agent or no schedule. */
  bye_week?: number | null;
  /** True only in season, during that bye week. */
  on_bye_this_week?: boolean;
}

export interface PlayerAward {
  badge_id: string;
  category: string;
  /** modules/player_awards.py's PlayerBadge.family, e.g. "workhorse",
   * "bellcow", "targets", "pass-yards" — drives the per-award icon in
   * AwardsStrip, mirroring the web app's _accolade_kind/_accolade_emblem_svg
   * special-casing (modules/player_quick_view.py). */
  family: string;
  title: string;
  short_label: string;
  tier: 'gold' | 'silver' | 'bronze' | null;
  season: number | null;
  rank: number | null;
  metric_value: number | null;
  description: string;
  occurrence_count: number;
}

export interface PlayerAwardsResponse {
  ok: true;
  awards: PlayerAward[];
  reason: '' | 'not_found';
}

export interface GmTarget {
  player_id: string;
  source_surface: string;
  created_at: string | null;
  untouchable: boolean;
}

export interface GmTargetsResponse {
  ok: true;
  targets: GmTarget[];
  /** This plan's cap on saved targets, and Free's cap (server constants). */
  limit?: number;
  free_limit?: number;
  is_premium?: boolean;
}

export type GmTargetMutationReason = '' | 'at_cap' | 'not_available' | 'not_found';

export interface GmTargetMutationResponse {
  ok: boolean;
  reason: GmTargetMutationReason;
  cap?: number;
}

export interface PushMutationResponse {
  ok: boolean;
  reason: string;
  sent?: number;
}

// -----------------------------------------------------------------------
// College Football Prospect Scouting — crowdsourced shared signal (every
// signed-in user grades the same prospect pool; the aggregate feeds
// draft-class strength) + a personal watchlist layered on top. See
// modules/college_scouting.py and docs/supabase_college_scouting.sql.
// -----------------------------------------------------------------------

export interface ProjectedRating {
  /** 0-100. Always a projection from public data (see modules/prospect_rating.py), never a verified grade. */
  value: number;
  projected: true;
  label: string;
  basis: "draft_capital" | "college_production";
  confidence: "low" | "medium" | "high";
  components: Record<string, number>;
  /** Nominal weights in percent (production 45, efficiency 20, pedigree 20, class_year 15 pre-draft). */
  weights?: Record<string, number>;
  formula_version: number;
}

export interface ProspectScoutingAggregate {
  /** null when nobody has scouted this prospect yet — never a fabricated 0. */
  avg_grade: number | null;
  scout_count: number;
  avg_round_projection: number | null;
}

export interface MyScoutingReport {
  grade: number | null;
  round_projection: number | null;
  note: string;
  /** True (the default) = other scouts never see your display name next to this report. */
  anonymous?: boolean;
}

export interface CollegeProspect {
  id: string;
  name: string;
  position: string;
  school: string;
  draft_year: number | null;
  aggregate: ProspectScoutingAggregate;
  /** Automated projection; null when there is not enough real data to rate him. */
  projected_rating?: ProjectedRating | null;
  /** List-row stats (additive; absent from older servers). Last season's line for his own position, or null. */
  last_season?: ProspectLastSeason | null;
  class_year?: number | null;
  height_in?: number | null;
  weight_lb?: number | null;
  school_logo_url?: string | null;
  /** Pro only: his PPA per play. */
  ppa_avg?: number | null;
  my_report: MyScoutingReport | null;
  on_watchlist: boolean;
  /** Set once he is drafted and mapped: the card hands off to the normal NFL player card. */
  sleeper_player_id?: string | null;
}

export interface CollegeProspectsResponse {
  ok: true;
  prospects: CollegeProspect[];
  // False when the real Supabase catalog isn't configured/migrated/
  // reachable yet. There is no fabricated-data fallback — `prospects` is
  // simply empty in that case, and the screen's existing "No prospects
  // yet" empty state covers it.
  catalog_available: boolean;
  reason: string;
  /** False when the person's own followed list or grades could not be read; absent from older servers (treated as readable). */
  own_lists_available?: boolean;
  /** The list is free; `false` only means grading and following are Pro. */
  is_premium?: boolean;
  upsell?: { title: string; body: string; cta?: string } | null;
  /** Rows matching the query before paging, and the whole catalog. Absent from older servers. */
  total?: number;
  total_all?: number;
}

export interface CollegeProspectsQuery {
  q?: string;
  position?: string;
  sort?: string;
  watchlist?: boolean;
  draft_year?: number;
  limit?: number;
  offset?: number;
}

export function collegeProspectsPath(query: CollegeProspectsQuery = {}): string {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.position && query.position !== "All") params.set("position", query.position);
  if (query.sort) params.set("sort", query.sort);
  if (query.watchlist) params.set("watchlist", "true");
  if (query.draft_year) params.set("draft_year", String(query.draft_year));
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const qs = params.toString();
  return qs ? `/v1/scouting/prospects?${qs}` : "/v1/scouting/prospects";
}

export interface ScoutingMutationResponse {
  ok: boolean;
  reason: string;
}

// Mirrors modules/college_scouting.py's MIN_GRADE/MAX_GRADE/
// MIN_ROUND_PROJECTION/MAX_ROUND_PROJECTION exactly — the server is the
// real source of truth (422s outside this range), these just keep the
// grading UI's picker options in sync without a round trip.
export const MIN_GRADE = 1;
export const MAX_GRADE = 5;
export const MIN_ROUND_PROJECTION = 1;
export const MAX_ROUND_PROJECTION = 7;

// Matches modules/push_triggers.py's TOGGLEABLE_PUSH_CATEGORIES.
export type PushCategory =
  | 'top_priority'
  | 'watch'
  | 'recap'
  | 'injury'
  | 'team_situation'
  | 'trade_followup'
  | 'lineup_lock'
  | 'waiver_reminder'
  | 'trade_deadline'
  | 'weekly_roundup'
  | 'sim_week_ready'
  | 'sim_leagues';

/** The on/off key of every push group. `sim_leagues` is there only while the server has Fantasy Sim alerts switched on. */
export type PushCategories = Record<Exclude<PushCategory, 'sim_leagues'>, boolean> & { sim_leagues?: boolean };

export interface PushPreferencesResponse {
  ok: boolean;
  categories: PushCategories;
}

/** GET/POST /v1/notifications/preferences (modules.notification_prefs):
 * quiet hours, weekly cap, per-league mute and digest, on top of the
 * per-category toggles above. */
export type NotificationLeagueMode = 'all' | 'critical' | 'mute';
export type NotificationDeliveryMode = 'instant' | 'digest';

export interface NotificationPrefs {
  quiet_hours_enabled: boolean;
  quiet_start: number;
  quiet_end: number;
  timezone: string;
  /** null = the server default */
  weekly_cap: number | null;
  league_overrides: Record<string, NotificationLeagueMode>;
  category_modes: Partial<Record<PushCategory, NotificationDeliveryMode>>;
  digest_hour: number;
  critical_breaks_quiet: boolean;
}

export type NotificationPrefsPatch = Partial<Omit<NotificationPrefs, 'league_overrides' | 'category_modes'>> & {
  league_overrides?: Record<string, NotificationLeagueMode>;
  category_modes?: Partial<Record<PushCategory, NotificationDeliveryMode>>;
};

export interface NotificationCapPreset {
  key: string;
  label: string;
  cap: number;
}

export interface NotificationPreferencesResponse {
  ok: boolean;
  categories: PushCategories;
  prefs: NotificationPrefs;
  default_weekly_cap: number;
  cap_presets: NotificationCapPreset[];
  critical_categories: PushCategory[];
  league_modes: NotificationLeagueMode[];
}

/** GET/POST /v1/community/preferences. Same shape as web-next's
 * CommunityPreferencesResponse: `opted_out` true means "keep MY trades out
 * of the Community Trade Feed". */
export interface CommunityPreferencesResponse {
  ok: boolean;
  opted_out: boolean;
}

export type UiDensityValue = 'guided' | 'compact';

export type ThemeModeValue = 'light' | 'dark' | 'auto';

export type ExperienceLevelValue = 'new_to_fantasy' | 'beginner' | 'advanced';

export type ExperienceGoalValue = 'win_now' | 'rebuilding' | 'exploring';

export interface DevicePreferencesResponse {
  ok: boolean;
  ui_density: UiDensityValue;
  theme_mode: ThemeModeValue;
  /** False when the account never picked a theme (theme_mode is then the
   * "dark" fallback, not a choice). Web uses it; the app ignores it. */
  theme_mode_set?: boolean;
  experience_level?: ExperienceLevelValue | null;
  experience_goal?: ExperienceGoalValue | null;
  last_league: { league_id: string; league_name: string } | null;
}

export type DashboardItemCategory = 'top_priority' | 'watch' | 'waiver_opportunity' | 'league_movement';

export interface DashboardTradePresentation {
  trade_package: TradePackage;
  trade_gain: number;
  trade_confidence_label: string;
  trade_market_realism_label: string;
  partner_team_name: string;
  // Team posture the idea was graded under (modules/trade_posture.py); additive.
  posture?: TradePosture | null;
  posture_label?: string;
  posture_note?: string;
  posture_alignment?: 'aligned' | 'neutral' | 'costly' | '';
  lineup_points?: number | null;
  /** Set only on a Bye Week Cover item (modules/bye_cover.py), which has no trade_package. */
  bye_cover?: { week: number; weeks_away: number; slot_label: string; depth: number; also_on_bye: number };
}

export interface DashboardMentionedPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  player_tier: string;
  injury_status?: string;
}

export interface DashboardItem {
  category: DashboardItemCategory;
  headline: string;
  reason: string;
  supporting_context: string;
  destination: string;
  route_player_id: string;
  route_player_name: string;
  /** Real player identity for a compact player module — sourced from the
   * same valued-player row the tile itself was built from
   * (modules.dashboard_engine). Empty string / null when this tile's
   * underlying row genuinely lacks the field (older tile shapes, or a pick
   * asset rather than a player) — never fabricated, so render nothing
   * rather than a placeholder. */
  route_player_position: string;
  route_player_team: string;
  route_player_tier: string;
  route_player_score: number | null;
  /** Sleeper status for the route player ('' when healthy / unknown). */
  route_player_injury_status?: string;
  /** Every player the tile's text names (e.g. "3 injured starters"), not
   * just route_player_*. Absent on older cached responses. */
  mentioned_players?: DashboardMentionedPlayer[];
  recommendation_narrative: Record<string, unknown> | null;
  presentation: DashboardTradePresentation | null;
  recommendation_id: string;
  /** Real tier word for a Next Move priority-ladder tile (e.g. "Priority" /
   * "Urgent" / "Watch" / "Opportunity" — modules.dashboard_engine's
   * NEED_TIER_LABELS). Empty string for every other tile (trade/waiver/etc.)
   * — never a fabricated confidence score. */
  tier_label: string;
}

export interface InjuryImpactPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  /** Same canonical stored tier every other player-identity surface reads
   * (e.g. RankedPlayer.tier) — empty string when this roster row has no
   * tier on file, never a fabricated one. */
  tier: string;
  /** Sleeper's raw status string (e.g. "Questionable"/"Out"). */
  injury_status: string;
  /** The engine's severity word (e.g. "major"/"moderate") — see PresentationAsset. */
  injury_level: string;
  /** "starter" / "weekly" / "depth" / "future asset" — how the player is used. */
  roster_relevance: string;
  /** "current" / "recent" / "aging" / "stale" / "update unknown". */
  freshness_label: string;
  player_value_score: number | null;
  impact_contribution: number | null;
}

export interface TeamSnapshot {
  wins: number | null;
  losses: number | null;
  ties: number | null;
  health_flag: string;
  /** The "why" behind health_flag — the same already-computed fields web
   * renders as its "Key injuries:" caption and injury impact note. */
  key_injuries_summary: string;
  top_injury_impact_summary: string;
  top_injury_impact_players: InjuryImpactPlayer[];
  /** The real total driving health_flag — top_injury_impact_players above
   * is trimmed to a couple of cards, so its .length undercounts. */
  injured_starters: number | null;
  average_age: number | null;
  power_rank: number | null;
  power_rank_tied: boolean;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  starter_rank?: number | null;
  starter_rank_tied?: boolean;
  bench_rank?: number | null;
  bench_rank_tied?: boolean;
}

export interface DashboardEntitlementInfo extends EntitlementGateInfo {
  visible_count: number;
  hidden_count: number;
  /** The server's Free cap on next moves (FREE_DASHBOARD_VISIBLE_ITEMS). */
  free_limit?: number;
}

/** One row of the Dashboard's "This week" strip (modules/this_week.py). */
export interface ThisWeekRow {
  key: 'lineup' | 'waiver' | 'trade';
  status: string;
  tone: 'positive' | 'risk' | 'waiver' | 'trade' | 'neutral';
  headline: string;
  why: string;
  cta_label: string | null;
  route: 'matchup' | 'waivers' | 'trade_hub' | null;
  player_id: string;
}

export interface ThisWeek {
  mode: 'in_season' | 'next_action';
  week: number | null;
  rows: ThisWeekRow[];
  /** The league's waiver day (Sleeper numbering, Monday = 0). Additive; absent on older servers or for daily waivers, clients then assume Tue/Wed. */
  waiver_day_of_week?: number | null;
  next_action: {
    headline: string;
    why: string;
    cta_label: string;
    route: 'draft_center' | 'live_draft' | 'trade_hub' | 'connect_league';
  } | null;
}

export interface DashboardResponse {
  ok: true;
  /** ISO time of the oldest last-known provider payload served because a refresh failed (429 / timeout / outage). Absent on live data. */
  sleeper_data_as_of?: string;
  /** Additive; absent on older servers, null when there is nothing real to show. */
  this_week?: ThisWeek | null;
  /** Sleeper's league status, sent only with an empty roster so the page can tell a draft still running from a team with no players. */
  league_status?: string;
  items: DashboardItem[];
  quiet: boolean;
  quiet_reason?: string;
  team_snapshot: TeamSnapshot | null;
  entitlement?: DashboardEntitlementInfo;
  reason: string;
  /** Only present (true) on the progressive first call
   * (`defer_trade_ideas=true`): the Top Trade Opportunity tile was left out
   * and the full response is still to come. */
  trade_ideas_deferred?: boolean;
  /** League trade-deadline state (additive; absent on older servers). */
  trade_window?: TradeWindow | null;
  /** Effective team strategy (contender/rebuild/retool/...); frames the deadline card as buy vs sell. */
  team_strategy?: string;
  /** Imported (ESPN / Fleaflicker / MFL) leagues only: what this page leaves out and why. */
  platform_notice?: string;
}

/**
 * "Guess the Player" mini-game (coridian_, 2026-10-19: "on the app it would
 * be a pop-up") — mirrors web-next's GuessThePlayer* types (web-next/src/
 * lib/api.ts) exactly, since both clients hit the same GET /v1/guess-the-
 * player / POST /v1/guess-the-player/answer (services/mobile_api_service.py).
 * See modules/guess_the_player.py's module docstring for the real selection
 * spec. `stat_line` only ever holds real per-week fields this app tracks
 * (targets/receptions/rush or pass attempts) — never a fabricated yards/TD
 * figure.
 */
export interface GuessThePlayerStatLineItem {
  label: string;
  value: number;
}

export interface GuessThePlayerOption {
  player_id: string;
  name: string;
}

export interface GuessThePlayerPrompt {
  pick_id: string;
  season: number;
  week: number;
  position: string;
  /** Raw stored tier string (e.g. "depth") — same shape PlayerAvatar/
   * resolvePlayerTier already normalize everywhere else, so the ring can
   * render even before the reveal. */
  tier: string;
  stat_line: GuessThePlayerStatLineItem[];
  fantasy_points_ppr: number;
  options: GuessThePlayerOption[];
}

export interface GuessThePlayerStreak {
  current_streak: number;
  best_streak: number;
}

export interface GuessThePlayerCorrectIdentity {
  player_id: string;
  name: string;
  team: string;
  position: string;
  tier: string;
}

export interface GuessThePlayerResponse {
  ok: boolean;
  available: boolean;
  reason: string;
  prompt: GuessThePlayerPrompt | null;
  already_answered: boolean;
  last_result: 'correct' | 'incorrect' | null;
  /** Only ever populated when `already_answered` is true — never sent
   * alongside an unanswered prompt (that would leak the answer). */
  correct_player: GuessThePlayerCorrectIdentity | null;
  streak: GuessThePlayerStreak;
}

export interface GuessThePlayerAnswerResponse {
  ok: boolean;
  already_answered: boolean;
  correct: boolean;
  correct_player: GuessThePlayerCorrectIdentity;
  streak: GuessThePlayerStreak;
}

/**
 * "Who is who?" name-match mode — a SECOND, distinct daily mini-game
 * (coridian_, 2026-10-19, same Discord thread as Guess the Player above):
 * "you get two players and one player is, you know, a known name that's
 * good, and then one player is kind of an unknown name who maybe has
 * better stats than the known name, and so you pick and choose who is
 * who." Unlike Guess the Player, BOTH players' real identity is shown up
 * front — what's hidden is which of the two real, unlabeled stat lines
 * ("Slot A"/"Slot B") belongs to which player. Mirrors web-next's own
 * GuessThePlayerNameMatch* types exactly, since both clients hit the same
 * GET /v1/guess-the-player/name-match / POST
 * /v1/guess-the-player/name-match/answer. Its own daily pick and its own
 * persisted streak — never mixed with GuessThePlayerStreak above.
 */
export interface GuessThePlayerNameMatchIdentity {
  player_id: string;
  name: string;
  team: string;
  position: string;
  tier: string;
}

export interface GuessThePlayerNameMatchSlot {
  stat_line: GuessThePlayerStatLineItem[];
  fantasy_points_ppr: number;
}

export interface GuessThePlayerNameMatchPrompt {
  pick_id: string;
  season: number;
  week: number;
  famous_player: GuessThePlayerNameMatchIdentity;
  obscure_player: GuessThePlayerNameMatchIdentity;
  /** Keyed "A"/"B" — deliberately doesn't say which player each slot
   * belongs to; that's the guess. */
  slots: Record<string, GuessThePlayerNameMatchSlot>;
}

export interface GuessThePlayerNameMatchStreak {
  current_streak: number;
  best_streak: number;
}

export interface GuessThePlayerNameMatchCorrectPairing {
  famous_slot: string;
  obscure_slot: string;
}

export interface GuessThePlayerNameMatchResponse {
  ok: boolean;
  available: boolean;
  reason: string;
  prompt: GuessThePlayerNameMatchPrompt | null;
  already_answered: boolean;
  last_result: 'correct' | 'incorrect' | null;
  /** Only ever populated when `already_answered` is true — never sent
   * alongside an unanswered prompt (that would leak the pairing). */
  correct_pairing: GuessThePlayerNameMatchCorrectPairing | null;
  streak: GuessThePlayerNameMatchStreak;
}

export interface GuessThePlayerNameMatchAnswerResponse {
  ok: boolean;
  already_answered: boolean;
  correct: boolean;
  correct_pairing: GuessThePlayerNameMatchCorrectPairing;
  streak: GuessThePlayerNameMatchStreak;
}

/** The single highest-value-score player on a saved league's roster — the
 * top row of modules.dashboard_engine.build_league_summary's already-
 * computed roster_df, no new valuation math. Lean on purpose (not a full
 * RankedPlayer): just enough for the Portfolio share card's "standout
 * asset" avatar + name + score line. */
export interface PortfolioTopAsset {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  score: number | null;
}

/**
 * One saved league's row on the cross-league Portfolio screen — the exact
 * same per-league summary GET /v1/leagues/{id}/dashboard already builds
 * (modules.dashboard_engine.build_league_summary), condensed to what a
 * compact row needs. `top_item` is that league's single highest-priority
 * Next Move tile (same shape as DashboardItem) — "the one thing to do in
 * this league right now." `top_items` is the same already-ranked/deduped
 * signal list `top_item` is just the first entry of (a few short lines at
 * most — a roster player's value trending down, an injury, a live news
 * story, actionable waiver info — whichever of those are genuinely true for
 * this team right now, never padded to a fixed count), for the quick-glance
 * multi-line card coridian_ asked for instead of a single headline.
 * `franchise_rank`/`roster_value_rank` and `archetype`/`archetype_label`
 * come from the same cached modules.league_rankings rankings frame
 * `power_rank` already reads, run through
 * modules.team_eval.refine_team_directions — the identical, already-cached
 * pass GET /v1/leagues/{id}/team-rankings uses for its own archetype column.
 */
export interface PortfolioLeague {
  league_id: string;
  league_name: string;
  team_name: string;
  /** Sleeper team avatar id (same field web's TeamAvatar reads); '' when none. */
  team_avatar_url?: string;
  /** The team's roster id in the league (its fixed seat): the generated crest takes its colour from it. Absent on an older server. */
  roster_id?: string;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  health_flag: string;
  power_rank: number | null;
  power_rank_tied: boolean;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  roster_value_rank: number | null;
  roster_value_rank_tied: boolean;
  archetype: string | null;
  archetype_label: string | null;
  top_asset: PortfolioTopAsset | null;
  top_item: DashboardItem | null;
  top_items: DashboardItem[];
}

/** A saved league whose summary couldn't be built this time — Portfolio
 * shows every league that DID succeed rather than blanking the whole
 * screen over one broken league. */
export interface PortfolioFailedLeague {
  league_id: string;
  league_name: string;
  reason: string;
}

export interface PortfolioUpsell {
  title: string;
  body: string;
  cta?: string;
}

export interface PortfolioResponse {
  ok: true;
  is_premium: boolean;
  lens: string;
  leagues: PortfolioLeague[];
  failed_leagues: PortfolioFailedLeague[];
  /** Present only for a Free caller — Portfolio needs more than the one
   * league Free accounts can save, so Free gets this honest upsell instead
   * of an empty or broken screen. */
  upsell: PortfolioUpsell | null;
}

/** One saved league as listed by GET /v1/portfolio/leagues — just enough to
 * hold its place with a skeleton row and request that league's own row. */
export interface PortfolioSavedLeague {
  league_id: string;
  league_name: string;
}

/** GET /v1/portfolio/leagues — Portfolio's cheap index (Premium gate + the
 * caller's saved leagues, no per-league valuation work). `leagues`/
 * `failed_leagues` are always empty here; each league's row comes from
 * getPortfolioLeague. */
export interface PortfolioIndexResponse extends PortfolioResponse {
  saved_leagues: PortfolioSavedLeague[];
  reason?: string;
}

/** One player across the caller's leagues (GET /v1/portfolio/exposure). */
export interface PortfolioExposurePlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  leagues_owned: number;
  league_names: string[];
  leagues: Array<{ league_id: string; league_name: string; value: number }>;
  share_of_leagues: number;
  value: number;
  share_of_value: number;
}

export interface PortfolioExposure {
  league_count: number;
  player_count: number;
  total_value: number;
  players: PortfolioExposurePlayer[];
  by_position: Array<{ position: string; value: number; share_of_value: number; roster_spots: number }>;
  concentration: {
    top_n: number;
    top_share_of_value: number;
    top_players: Array<{ player_id: string; name: string; value: number }>;
  };
}

/** GET /v1/portfolio/exposure (Pro). A Free caller gets `upsell` and no
 * `exposure`. ESPN leagues, and any that can't be read, are in `skipped_leagues`. */
export interface PortfolioExposureResponse {
  ok: boolean;
  is_premium: boolean;
  lens: string;
  exposure: PortfolioExposure | null;
  skipped_leagues: PortfolioFailedLeague[];
  upsell: { title: string; body: string; cta?: string } | null;
  reason?: string;
}

/** GET /v1/portfolio/leagues/{leagueId} — one saved league's Portfolio row.
 * Exactly one of `league` / `failed_league` is set for a Premium caller. */
export interface PortfolioLeagueResponse {
  ok: true;
  is_premium: boolean;
  lens: string;
  league: PortfolioLeague | null;
  failed_league: PortfolioFailedLeague | null;
  upsell: PortfolioUpsell | null;
  /** Headline-first answer (`deferSignals`): `league.top_item(s)` are empty
   * because the signals are still being computed; absent on a complete row. */
  signals_pending?: boolean;
}

export interface PresentationAsset {
  asset_type: 'player' | 'pick';
  label?: string;
  player_id?: string;
  name?: string;
  position?: string;
  team?: string;
  age?: number | null;
  score?: number | null;
  role?: string;
  injury_status?: string;
  // A short severity word (e.g. "minor"/"significant") — separate from
  // injury_status, which is Sleeper's raw status string (e.g. "Questionable").
  injury_level?: string;
  opportunity_explanation?: string;
  tier?: string;
  // 0-99 "OVR" badge alongside the tier ring's color — see
  // modules.trade_hub_engine.generate_trade_idea_records' comment for how
  // it's computed. Null when the pool was too thin to rank, same contract
  // as every other overall_rating field (OverallRatingBadge renders
  // nothing for null).
  overall_rating?: number | null;
  season?: string;
  round?: string;
  pick_no?: number;
  projected_range?: string;
  // Pick identity/valuation fields — present when asset_type is 'pick',
  // mirroring DraftPickAsset so a trade idea's pick can open the same
  // PickDetailScreen the Draft Center and Trade Analyzer picker use.
  pick_id?: string;
  original_roster_id?: string;
  owner_roster_id?: string;
  original_team_name?: string;
  owner_team_name?: string;
  pick_tier?: string;
  tier_bucket?: string;
  base_score?: number | null;
  years_out?: number | null;
  future_discount?: number | null;
  team_modifier?: number | null;
  format_multiplier?: number | null;
  class_strength_multiplier?: number | null;
  prospect_strength_multiplier?: number | null;
  slot_percentile?: number | null;
  projected_slot_percentile?: number | null;
  /** Projected draft slot from the ORIGINAL owner's projected finish, e.g. "1.04". */
  projected_slot_label?: string | null;
  projected_slot_number?: number | null;
  early_probability?: number | null;
  mid_probability?: number | null;
  late_probability?: number | null;
  projection_confidence?: number | null;
  projection_source?: string | null;
  is_current_year_pick?: boolean | null;
}

export interface TradePackage {
  send: PresentationAsset[];
  receive: PresentationAsset[];
  // Signed value-delta string (e.g. "+150"/"-800") and the confidence label,
  // computed server-side alongside send/receive — already shipping in the
  // response, just wasn't declared here before.
  value_edge: string;
  confidence: string;
}

export interface TeamSheetPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  age: number | null;
  injury_status: string;
  value: number | null;
  slot: "starter" | "bench" | "ir" | "taxi";
}

export interface TeamSheetSeason {
  season: string;
  league_id: string;
  wins: number;
  losses: number;
  ties: number;
  points_for: number;
  place: number | null;
  of: number;
}

/** GET /v1/leagues/{id}/teams/{roster_id}/sheet: the Desk team sheet (real Sleeper data). */
export interface TeamSheetResponse {
  ok: boolean;
  reason: string;
  roster_id: string;
  is_me?: boolean;
  team?: { team_name: string | null; owner_name: string | null; avatar_url: string | null };
  record?: {
    wins: number | null;
    losses: number | null;
    ties: number | null;
    label: string | null;
    standing_rank: number | null;
    points_for: number | null;
    playoff_status: string;
  };
  power_rank?: number | null;
  teams?: number;
  streak?: string;
  projected_total?: number | null;
  next_game?: { week: number; opponent: { roster_id: string; name: string } } | null;
  positions?: Array<{ pos: string; level: "strength" | "solid" | "need"; rank: number; teams: number; depth: number }>;
  strengths?: string[];
  needs?: string[];
  injuries?: TeamSheetPlayer[];
  roster?: TeamSheetPlayer[];
  history?: TeamSheetSeason[];
}

export interface TradeIdea {
  /** Short neutral line on why the idea fits (or not) the partner: need, posture, age. */
  partner_fit_reason?: string;
  /** Set when the idea would overfill the roster; its numbers already include the cuts. */
  roster_overflow?: RosterOverflow | null;
  partner_team_name: string;
  /** Set when the partner is matched to exactly one roster; opens the team sheet. */
  partner_roster_id?: string | null;
  partner_team_avatar_url: string | null;
  /** Real untruncated per-side value totals (same fields web reads). */
  send_score?: number;
  receive_score?: number;
  // Real archetype label (e.g. "Rebuilding", "Aging Contender") from the
  // same computation /v1/leagues/{id}/team-rankings uses — empty when it
  // couldn't be matched to a roster.
  partner_team_archetype_label: string;
  // Real buy/sell pattern from this partner's actual Sleeper trade history
  // (modules.team_trade_history) — "Seller"/"Buyer"/"Neutral". Context
  // only; doesn't change trade_gain, confidence_label, or category.
  partner_trade_tendency: string;
  rationale: string;
  trade_gain: number;
  confidence_label: string;
  market_realism_label: string;
  reasoning_tags: string[];
  package: TradePackage;
  // "Headline Recommendation" for the top-ranked idea, otherwise one of
  // High Confidence / Need-Based / Contender / Rebuild / Draft Capital /
  // Age Optimization / Health Relief — matches web's Trade Hub categories.
  category: string;
  // Favorable / Fair / Slight Overpay / Major Overpay — a presentation
  // bucket derived from trade_gain, not a new/different number.
  value_edge_band: string;
  // "high_impact" (High confidence), "buy_low" (receiving a player whose
  // real opportunity_label reads Backup With Upside/Committee Back —
  // role trending up, price probably hasn't caught up), "sell_high"
  // (sending a Starter At Risk — established value, opportunity already
  // softening), or "" — real signals already on the idea, not new scoring.
  impact_tag: string;
  // player_ids from package.receive that are on the caller's Watchlist
  // watchlist — lets the card call out "lands your target" without a
  // second lookup, since package.receive already has the matching name.
  landed_gm_target_player_ids: string[];
  // Team posture the idea was graded and ranked under (modules/trade_posture.py);
  // the same one the Trade Analyzer uses. Additive: absent on older servers.
  posture?: TradePosture | null;
  // Honest Analyzer label when the idea is a trade-off ("GOOD VALUE, COSTS YOUR LINEUP").
  posture_label?: string;
  posture_note?: string;
  posture_alignment?: 'aligned' | 'neutral' | 'costly' | '';
  lineup_points?: number | null;
  // All Trades only: which roster this idea was generated for (not
  // necessarily the caller's own), and that roster's real team name so a
  // card can read "Team A <-> Team B" instead of just naming the partner.
  // Both absent on regular Trade Hub ideas (always the caller's own).
  source_roster_id?: string;
  source_team_name?: string;
}

export interface TradeHubEntitlement {
  is_premium: boolean;
  approved_count: number;
  visible_count: number;
  hidden_count: number;
  free_limit: number;
  ad_bonus_per_unlock: number;
  max_ad_unlocks: number;
  ad_unlocks_applied: number;
}

export interface TradeHubHold {
  verdict: 'hold';
  reason: string;
  headline: string;
  why: { factor: string; text: string }[];
  /** True when ideas below are still worth a look, but optional. */
  ideas_optional: boolean;
}

export interface TradeHubResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: true;
  ideas: TradeIdea[];
  reason: string;
  entitlement?: TradeHubEntitlement;
  /** reason === 'trade_deadline_passed' carries this user-facing copy. */
  message?: string;
  trade_window?: TradeWindow;
  /** Effective team strategy these ideas were generated under. */
  team_strategy?: string;
  hold?: TradeHubHold | null;
  posture_sentence?: string;
  /** The resolved team posture these ideas were graded and ranked under. */
  posture?: TradePosture | null;
}

/** Why a Trade Finder "closest option" is NOT a realistic trade yet
 * (modules.trade_ideas.finder_closest_note). */
export interface TradeFinderNote {
  stage: string;
  /** 'Stretch', 'Overpay', 'We added' or 'Without <asset>': never blank, and a
   * near miss is never presented as realistic. */
  label: string;
  reason: string;
  value_gap?: number;
  /** Selected assets a 'Without ...' alternative leaves out. */
  missing?: string[];
  /** Picks WE added to a result ('We added'). */
  added?: string[];
}

/** A selected asset the search could not include, with why. */
export interface TradeFinderBlockedAsset {
  asset: string;
  code: string;
  reason: string;
}

export interface TradeFinderSearchReason {
  code: string;
  count: number;
  text: string;
}

/** GET .../trade-finder `search` block. `error` means the search crashed,
 * which is not the same as "no trades exist". */
export interface TradeFinderSearch {
  status: 'found' | 'closest' | 'none' | 'error' | 'selected_assets_blocked';
  found: number;
  closest: number;
  /** Plain-English summary, never blank. */
  headline?: string;
  /** Typed reason, 'selected_assets_blocked: <asset> because <reason>'. */
  reason?: string;
  blocked?: TradeFinderBlockedAsset[];
  overpay?: number;
  selection?: { labels: string[]; value: number };
  reasons?: TradeFinderSearchReason[];
  partners_checked?: number;
}

/** One built offer from GET .../trade-target (modules.trade_target_offers). */
export interface TradeTargetOffer {
  rank: number;
  title: string;
  send: Array<{ kind: 'player' | 'pick'; id: string; label: string; position: string; value: number }>;
  receive: Array<{ kind: 'player' | 'pick'; id: string; label: string; position: string; value: number }>;
  package: TradePackage;
  send_value: number;
  receive_value: number;
  verdict: string;
  value_delta: number | null;
  lineup_points: number | null;
  posture_label: string;
  acceptance: { label: 'Likely' | 'Possible' | 'Long shot'; reason: string };
  /** Plain-English cost against his value, e.g. "You'd pay about 700 more than his value." */
  price_note?: string;
  /** True when no package cleared the strict bar and these are the closest ones. */
  closest?: boolean;
  why: string[];
  they_gain: string;
  you_gain: string;
}

/** GET .../trade-target: 2-3 built offers to get a player off another roster. */
export interface TradeTargetResponse {
  ok: boolean;
  /** found | none | locked | own_player | not_rostered | unavailable | no_roster | deadline_passed | error */
  status: string;
  headline?: string;
  offers: TradeTargetOffer[];
  target?: { id: string; label: string; position: string; value: number; roster_id: number };
  partner?: { roster_id: number; team_name: string };
  is_premium: boolean;
  upsell: PremiumUpsell | null;
}

export type TradeFinderClosestIdea = TradeIdea & { finder_note?: TradeFinderNote };

export interface TradeFinderResponse extends Omit<TradeHubResponse, 'ideas'> {
  /** Every package includes ALL selected assets. A package carrying a pick we
   * added has `finder_note.label === 'We added'`. */
  ideas: TradeFinderClosestIdea[];
  /** Labelled stretches (overpay), near misses and 'Without X' alternatives.
   * Older servers omit it. */
  closest?: TradeFinderClosestIdea[];
  search?: TradeFinderSearch;
  /** Pro-only feature: false (with `upsell`) when the server withheld the ideas. */
  is_premium?: boolean;
  upsell?: { title: string; body: string; cta?: string } | null;
}

export interface AllTradesEntitlement {
  is_premium: boolean;
  free_limit: number;
  ad_bonus_per_unlock: number;
  max_ad_unlocks: number;
  ad_unlocks_applied: number;
  // Free-only ideas remaining after this page, carried forward via
  // shownCount on the next "Load More" call.
  remaining_free: number;
}

export interface AllTradesResponse {
  ok: true;
  ideas: TradeIdea[];
  has_more: boolean;
  next_cursor: number;
  total_teams: number;
  entitlement: AllTradesEntitlement;
}

// Matches the backend's MAX_PLAYER_IDS_PER_REQUEST — batch client-side so a
// large roster/league fetch can't silently exceed it.
const MAX_PLAYER_IDS_PER_REQUEST = 300;

// ---- Live Draft / Referral / Guess-the-Player leaderboard --------------
// Mirrors web-next/src/lib/api.ts exactly: same backend routes, no new
// endpoints. Privacy masking already runs on every parsed response.

export interface PremiumUpsell {
  title: string;
  body: string;
  /** The button word for this person ("Upgrade", "Resubscribe", ...). Older servers omit it. */
  cta?: string;
}

export interface LiveDraftSummary {
  draft_id: string;
  season: string;
  status: 'drafting' | 'paused' | 'pre_draft' | 'complete' | string;
  rounds: number;
  name: string;
}

export interface LiveDraftDiscoveryResponse {
  ok: boolean;
  error: string;
  drafts: LiveDraftSummary[];
  active_draft_id: string;
  is_premium: boolean;
  upsell: PremiumUpsell | null;
}

export interface LiveDraftPickRow {
  pick_no: number;
  round: number;
  round_pick: string;
  player_id: string;
  player_name: string;
  position: string;
  team: string;
  fantasy_team: string;
  is_mine: boolean;
}

export interface LiveDraftRecommendation {
  /** Why this player fits this team (needs, aging room, ADP gap, class strength); absent with the flag off. */
  context_notes?: string[];
  player_id: string;
  name: string;
  position: string;
  team: string;
  age: number | null;
  tier: string;
  league_adjusted_draft_score: number | null;
  overall_rating: number | null;
  recommendation_role: string;
  recommendation_reason: string;
  position_need_impact: string;
  immediate_roster_impact: string;
  confidence: string;
  adp_delta: number | null;
  adp?: number | null;
  adp_label?: string | null;
  adp_verdict?: string | null;
  adp_read?: string | null;
  adp_trend?: number | null;
  adp_drafts?: number | null;
  adp_est_sf?: number | null;
  adp_est_sf_delta?: number | null;
  adp_est_sf_label?: string | null;
}

export interface LiveDraftRankingRow {
  player_id: string;
  name: string;
  position: string;
  team: string;
  age: number | null;
  tier: string;
  is_rookie: boolean;
  adp_delta?: number | null;
  adp?: number | null;
  adp_label?: string | null;
  adp_verdict?: string | null;
  adp_read?: string | null;
  adp_trend?: number | null;
  adp_drafts?: number | null;
  adp_est_sf?: number | null;
  adp_est_sf_delta?: number | null;
  adp_est_sf_label?: string | null;
  overall_rank: number | null;
  position_rank: number | null;
  canonical_overall_rank: number | null;
  canonical_position_rank: number | null;
  rank_scoring_format: string;
  rank_unavailable_reason: string;
  base_value: number | null;
  format_adjustment: number | null;
  scarcity_score: number | null;
  roster_fit_score: number | null;
  age_strategy_adjustment: number | null;
  availability_adjustment: number | null;
  league_adjusted_draft_score: number | null;
  overall_rating: number | null;
  /** Always 0 off the wire; the client diffs consecutive polls (lib/liveDraft.ts). */
  movement: number;
  recommendation_label: string;
  recommendation_reason: string;
}

export interface LiveDraftTeamRow {
  roster_id: number;
  team_name: string;
  is_mine: boolean;
  team_rank: number;
  movement: number;
  trend_label: string;
  live_team_score: number;
  roster_count: number;
  pick_count: number;
  positions: string;
  top_player: string;
  /** The top player's id (face); absent on older servers or an empty roster. */
  top_player_id?: string | null;
  starter_value: number;
  total_value: number;
}

/** modules.live_draft_context.summary: the team's stance, true needs, aging rooms and class read. */
export interface LiveDraftContext {
  parts: string[];
  lines: string[];
}

export interface LiveDraftStateResponse {
  draft_context?: LiveDraftContext;
  ok: boolean;
  adp_source?: AdpSource | null;
  adp_est_sf_note?: string | null;
  reason: string;
  is_premium: boolean;
  upsell: PremiumUpsell | null;
  pick_data_stale: boolean;
  status: 'drafting' | 'paused' | 'pre_draft' | 'complete' | string;
  rounds: number;
  teams: number;
  picks_made: number;
  current_pick: number;
  current_round: number;
  current_team_name: string;
  current_manager_name: string;
  my_slot: number;
  is_my_pick: boolean;
  picks_until_mine: number | null;
  my_upcoming_picks: number[];
  positional_run: string;
  last_updated: string;
  score_label: string;
  league_settings: { qb_format: string; scoring_format: string; league_format: string };
  recommendations: LiveDraftRecommendation[];
  pick_rows: LiveDraftPickRow[];
  rankings: LiveDraftRankingRow[];
  team_rankings: LiveDraftTeamRow[];
}

export interface LiveDraftPickOption {
  pick_key: string;
  label: string;
}

export interface LiveDraftTradeEvaluatorOptionsResponse {
  ok: boolean;
  reason: string;
  pick_data_stale: boolean;
  pick_options: LiveDraftPickOption[];
}

export interface LiveDraftTradeAsset {
  asset_type: 'player' | 'pick';
  player_id: string | null;
  name: string | null;
  label: string | null;
  position: string | null;
  team: string | null;
  age: number | null;
  score: number | null;
  injury_status: string | null;
  tier: string | null;
  season: string | null;
  round: string | null;
  owner_team_name: string | null;
}

export interface LiveDraftTradeEvaluatorResponse {
  ok: boolean;
  reason: '' | 'stale_picks' | 'assets_not_found' | 'no_player_data';
  stale_pick_keys: string[];
  send_assets?: LiveDraftTradeAsset[];
  receive_assets?: LiveDraftTradeAsset[];
  send_total?: number;
  receive_total?: number;
  delta?: number;
  verdict?: string;
}

/** GET /v1/referrals/my-code */
export interface ReferralStatusResponse {
  ok: boolean;
  code: string;
  link: string;
  connected_count: number;
  comp_months_granted: number;
  comp_until: string | null;
  comp_is_active: boolean;
  comp_months_remaining_capacity: number;
  referrals_per_comp_month: number;
  max_comp_months: number;
  progress_toward_next_month: number;
  referrals_needed_for_next_month: number;
  max_referrals_rewarded: number;
}

export interface GuessThePlayerLeaderboardEntry {
  member_id: string;
  display_name: string;
  current_streak: number;
  best_streak: number;
  rank: number;
  is_viewer: boolean;
}

export interface GuessThePlayerLeaderboardResponse {
  ok: boolean;
  /** False only when backend service-role Supabase access isn't configured. */
  configured: boolean;
  stat_line: { entries: GuessThePlayerLeaderboardEntry[] };
  name_match: { entries: GuessThePlayerLeaderboardEntry[] };
}

/** GET /v1/founder/analytics — mirrors modules.founder_analytics.build_report's
 * return shape exactly (services/mobile_api_service.py's get_founder_analytics
 * serializes it as-is, no reshaping). Gated server-side on the caller's own
 * Supabase Auth app_metadata.founder_ops claim — any non-founder caller gets
 * a real 403, never an empty/filtered report (see that endpoint's docstring).
 */
export interface FounderAnalyticsProductModule {
  module: string;
  users: number;
  sessions: number;
  views: number;
  meaningful_interactions: number;
}

export interface FounderAnalyticsNamedCount {
  event: string;
  label: string;
  /** null when the count could not be read ("Not available") or no build sends the event ("Not tracked"). */
  count: number | null;
  status?: 'not_tracked';
  available?: boolean;
}

export interface FounderAnalyticsFeatureUse {
  feature: string;
  action: string;
  total: number;
  web: number;
  ios: number;
  android: number;
  free: number;
  pro: number;
}

export interface FounderAnalyticsLatencyStat {
  p50: number | null;
  p90: number | null;
  p95: number | null;
  n: number;
}

export interface FounderAnalyticsStorage {
  kind: "supabase" | "host_local_jsonl";
  file_name: string;
  directory: string;
  exists: boolean;
  size_bytes: number;
  writes_enabled: boolean;
  retention_days: number;
  survives_render_deploy: boolean;
  multi_instance: string;
  scope_label: string;
}

export interface FounderOnboardingFunnel {
  started_users: number;
  completed_users: number;
  completion_rate_pct: number | null;
  skipped_users: number;
  skip_rate_pct: number | null;
  steps: { step: string; step_index: number; users: number; drop_off_pct: number | null; skipped_users: number }[];
  experience: Record<string, { users: number; pct: number }>;
}

export interface FounderBeginnerPath {
  has_data: boolean;
  window_users: number;
  steps: { step: string; label: string; users: number; ever_reached: number; from_previous_pct: number | null }[];
  note: string | null;
}

export interface FounderPracticeFunnelStep {
  step: string;
  label: string;
  users: number;
  from_previous_pct: number | null;
  from_started_pct: number | null;
}

export interface FounderPracticeSeasonFunnel {
  has_data: boolean;
  window_users: number;
  steps: FounderPracticeFunnelStep[];
  split: Record<string, { label: string; users: number; steps: FounderPracticeFunnelStep[] }>;
  note: string | null;
}

export interface FounderEspnImportOutcomes {
  espn_private: number;
  espn_not_found: number;
  espn_error: number;
  total_failed: number;
  private_pct: number;
}

export interface FounderAccountCensusWindow {
  new_permanent: number;
  new_permanent_previous: number;
  new_anonymous: number;
  new_anonymous_previous: number;
  guest_conversions: number;
  guest_conversions_previous: number;
  new_permanent_by_provider: Record<string, number>;
}

/** Authoritative Supabase Auth account census (aggregate counts only). Separate from event-based signup numbers. */
export interface FounderAccountCensus {
  available: boolean;
  reason?: string;
  stale?: boolean;
  generated_at?: string;
  total_permanent?: number;
  total_anonymous?: number;
  total_guest_conversions?: number;
  permanent_by_provider?: Record<string, number>;
  windows?: Record<string, FounderAccountCensusWindow>;
  daily_history?: Array<{
    date: string;
    new_permanent: number;
    new_anonymous: number;
    guest_conversions: number;
    new_permanent_by_provider: Record<string, number>;
  }>;
  excluded?: { internal_test_permanent: number; internal_test_anonymous: number; deleted: number };
}

export interface FounderAnalyticsReport {
  /** False when the event log could not be read: every number is then absent, never 0. Absent on older servers (treat as true). */
  available?: boolean;
  read_source?: string;
  /** Corrected blocks (audience, funnel, sign-ups, imports, freshness); formatted by lib/founderAnalyticsBlocks. */
  audience?: Record<string, unknown>;
  onboarding_conversion?: Record<string, unknown>;
  data_freshness?: Record<string, unknown>;
  /** Supabase Auth account census; absent on older servers. */
  account_census?: FounderAccountCensus;
  window_key: string;
  window_label: string;
  measured: boolean;
  event_count: number | null;
  sessions: number | null;
  anonymous_users: number | null;
  bot_filtered_sessions?: number | null;
  hashed_accounts: number | null;
  product_modules: FounderAnalyticsProductModule[];
  decision_engagement: FounderAnalyticsNamedCount[];
  premium: FounderAnalyticsNamedCount[];
  checkout_intervals: Record<string, number>;
  /** Event counts by client platform (web / ios / android). */
  platforms?: Record<string, number>;
  /** feature_use events by (feature, action) with platform and Free/Pro split. */
  feature_use?: FounderAnalyticsFeatureUse[];
  /** Onboarding funnel from stored events; null/absent when none stored. */
  onboarding_funnel?: FounderOnboardingFunnel | null;
  /** Failed ESPN import attempts by result; null/absent when none stored. */
  espn_import_outcomes?: FounderEspnImportOutcomes | null;
  /** Beginner practice-season funnel; has_data false (no steps) until the new events are stored. */
  beginner_path?: FounderBeginnerPath | null;
  /** Practice-season funnel (started, first week, finished, joined a real league) with a Start here split. */
  practice_season_funnel?: FounderPracticeSeasonFunnel | null;
  errors: Record<string, number>;
  error_sessions: number;
  performance: Record<string, FounderAnalyticsLatencyStat>;
  startup_latency_buckets: Record<string, number>;
  storage: FounderAnalyticsStorage;
  unavailable: string[];
  partial_notes: string[];
}

export interface FounderAnalyticsResponse {
  ok: boolean;
  report: FounderAnalyticsReport;
}

export const FOUNDER_ANALYTICS_WINDOWS: Array<{ value: string; label: string }> = [
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All retained data" },
];

/** A real NFL league's code starts with 0 (never a sim lobby's): its lobby calls go to /v1/sim/real-leagues and answer in the sim lobby's shape (lib/simReal.ts). */
function lobbyPath(code: string): string {
  return `/v1/sim/${isRealCode(code) ? "real-leagues" : "lobbies"}/${encodeURIComponent(code)}`;
}

async function lobbyCall<T extends { lobby?: unknown }>(code: string, path: string, init?: Parameters<typeof authorizedRequest>[1]): Promise<T> {
  if (!isRealCode(code)) return authorizedRequest<T>(`${lobbyPath(code)}${path}`, init);
  const res = await authorizedRequest<RealEnvelope & T>(`${lobbyPath(code)}${path}`, init);
  return (res && "real_league" in res ? { ...res, ...realEnvelope(res) } : res) as T;
}

/** The draft's trade assets are read by the pick list and the partner list at once: one request serves both while it is in flight. */
const draftTradeAssetsInflight = new Map<string, Promise<SimGameTypes.SimDraftTradeAssetsResponse>>();
function sharedDraftTradeAssets(gameId: string, load: () => Promise<SimGameTypes.SimDraftTradeAssetsResponse>): Promise<SimGameTypes.SimDraftTradeAssetsResponse> {
  const open = draftTradeAssetsInflight.get(gameId);
  if (open) return open;
  const next = load().finally(() => draftTradeAssetsInflight.delete(gameId));
  draftTradeAssetsInflight.set(gameId, next);
  return next;
}

export const api = {
  /** Basketball weekly picks (/v1/basketball/*), behind the server's BASKETBALL_ENABLED flag. */
  basketball: createBasketballClient(authorizedRequest),
  /**
   * Arms/disarms showcase-mode masking of every response this client
   * returns. Called by ShowcaseModeProvider — nothing else should touch it.
   */
  setShowcaseModeEnabled,
  getMe: () => authorizedFetch<MeResponse>('/v1/me').then(normalizeMe),
  /** GDPR/CCPA data-access request — every row this account owns, as JSON. */
  exportMyData: () => authorizedFetch<{ ok: true; generated_at: string; user: object; tables: object }>('/v1/me/export'),
  getLeague: (leagueId: string) =>
    authorizedFetch<LeagueResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}`),
  getLeagueUsers: (leagueId: string) =>
    authorizedFetch<LeagueUsersResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/users`,
    ),
  getLeagueRosters: (leagueId: string) =>
    authorizedFetch<LeagueRostersResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/rosters`,
    ).then(normalizeLeagueRosters),
  getLeagueTeamProfiles: (leagueId: string) =>
    authorizedFetch<LeagueTeamProfilesResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/team-profiles`,
    ).then(normalizeLeagueTeamProfiles),
  getLeagueTeamRankings: (leagueId: string, options: { lens: ValuationLens }) =>
    authorizedFetch<LeagueTeamRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/team-rankings?lens=${encodeURIComponent(options.lens)}`,
    ),
  getManagerTendencies: (leagueId: string) =>
    authorizedFetch<ManagerTendenciesSummaryResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/managers/tendencies`,
    ),
  getManagerTendencyDetail: (leagueId: string, rosterId: string | number) =>
    authorizedFetch<ManagerTendenciesDetailResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/managers/${encodeURIComponent(String(rosterId))}/tendencies`,
    ),
  getTeamSheet: (leagueId: string, rosterId: string | number) =>
    authorizedFetch<TeamSheetResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(String(rosterId))}/sheet`,
    ),
  getTeamProfile: (leagueId: string, rosterId: string | number) =>
    authorizedFetch<OpponentProfileResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(String(rosterId))}/profile`,
    ),
  getLeaguePlayoffOdds: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<PlayoffOddsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/playoff-odds${query ? `?${query}` : ''}`,
    );
  },
  getCommissionerIntegrity: (leagueId: string, draftOrder: DraftOrderRule = 'unknown') =>
    authorizedFetch<CommissionerIntegrityResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/integrity?draft_order=${encodeURIComponent(draftOrder)}`,
    ).then(normalizeCommissionerIntegrity),
  // Lineup check: every team's set lineup vs best lineup this week (Pro).
  getCommissionerLineups: (leagueId: string, lens: string) =>
    authorizedFetch<CommissionerLineupsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/lineups?lens=${encodeURIComponent(lens)}`,
    ).then(normalizeCommissionerLineups),
  // The caller's saved draft-order rule (stored per user + league beside Team Situation).
  getDraftOrderRule: (leagueId: string) =>
    authorizedFetch<DraftOrderRuleResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/draft-order`),
  setDraftOrderRule: (leagueId: string, draftOrder: DraftOrderRule) =>
    authorizedPost<DraftOrderRuleResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/draft-order`, { draft_order: draftOrder }),
  // Trade veto calculator: a POST that grades a proposed trade on demand (not cacheable).
  postCommissionerVetoCheck: (leagueId: string, body: VetoCheckRequest) =>
    authorizedPost<VetoCheckResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/veto-check`, body),
  getGamesSeasonSim: (leagueId: string, options: { lens: ValuationLens }) =>
    authorizedFetch<GamesSeasonSimResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/games/season-sim?lens=${encodeURIComponent(options.lens)}`,
    ),
  postTradeOddsEffect: (leagueId: string, packages: TradeOddsPackageRequest[], options: { lens: ValuationLens }) =>
    authorizedPost<TradeOddsEffectResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/trade-odds-effect`, {
      packages,
      lens: options.lens,
    }),
  postGamesWhatIf: (leagueId: string, body: { add: string[]; drop: string[] }, options: { lens: ValuationLens }) =>
    authorizedPost<GamesWhatIfResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/games/season-sim/what-if?lens=${encodeURIComponent(options.lens)}`, body),
  getGamesPickem: (leagueId: string, week?: number) =>
    authorizedFetch<GamesPickemResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/games/pickem${week ? `?week=${week}` : ''}`,
    ),
  postGamesPick: (leagueId: string, body: { week: number; matchup_id: string; roster_id: string }) =>
    authorizedPost<GamesPickResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/games/pickem/pick`, body),
  getMyRoster: (leagueId: string) =>
    authorizedFetch<MyRosterResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/my-roster`),
  // Season Forecast (Pro one-tap forecast of a real league). UI only calls
  // /v1/sim/forecast; see docs/fantasy-sim-api.md. 404s until SIM_ENABLED is on.
  getSimForecast: (leagueId: string, rosterId?: string) =>
    authorizedFetch<SimForecastResponse>(
      `/v1/sim/forecast?league_id=${encodeURIComponent(leagueId)}${rosterId ? `&roster_id=${encodeURIComponent(rosterId)}` : ''}`,
    ),
  // Fantasy Sim: the GM Game (standalone, turn-based). docs/fantasy-sim-api.md
  // "GM game". Mutating calls answer 200 `reason: "premium_required"` once the
  // free preview is used up; callers classify with simGameGate().
  // Friend lobbies (invite and public): modules/sim/lobby.py. Answers 200 with `ok` and a `reason` like the rest of the sim.
  getSimLobbyOptions: () => authorizedRequest<SimLobbyOptions>("/v1/sim/lobbies/options"),
  listSimLobbies: (weekHours = 0) =>
    authorizedRequest<SimLobbyEnvelope>(`/v1/sim/lobbies${weekHours ? `?week_hours=${weekHours}` : ""}`),
  getSimLobby: (code: string) => lobbyCall<SimLobbyEnvelope>(code, ""),
  // `age_supported` tells the server this screen can ask the birth month and year, so a person with no answer on file is asked (modules/sim/age_check.py).
  createSimLobby: (body: SimLobbyCreateBody) =>
    authorizedRequest<SimLobbyEnvelope>("/v1/sim/lobbies", { method: "POST", jsonBody: { ...body, age_supported: true } }),
  // `seat` takes an open team of a started friend league as it stands (the team name is the team's own, so none is sent).
  joinSimLobby: (code: string, teamName: string, seat?: string, birth?: { birth_month: number; birth_year: number } | null) =>
    lobbyCall<SimLobbyEnvelope>(code, "/join", { method: 'POST', jsonBody: { ...(seat ? { seat } : { team_name: teamName }), ...(birth ?? {}), age_supported: true } }),
  leaveSimLobby: (code: string) =>
    lobbyCall<SimLobbyEnvelope>(code, "/leave", { method: "POST", jsonBody: {} }),
  // The starter's own IANA time zone goes with the start, so a new friends league keeps its game time on the wall clock through daylight saving.
  startSimLobby: (code: string) =>
    lobbyCall<SimLobbyEnvelope>(code, "/start", { method: "POST", jsonBody: simDeviceTimeZone() }),
  enterSimLobby: (code: string) =>
    authorizedRequest<SimLobbyEnvelope>(`/v1/sim/lobbies/${encodeURIComponent(code)}/enter`, { method: "POST", jsonBody: {} }),
  deleteSimLobby: (code: string) =>
    lobbyCall<SimLobbyEnvelope>(code, "", { method: "DELETE" }),
  // Friends leagues on the shared engine (SIM_FRIEND_SHARED_ENABLED): the host's settings, your own draft list, your lobbies and the public player pool.
  // Real NFL leagues (REAL_LEAGUES_ENABLED): the options page answers 404 while the flag is off, so the choice never appears.
  getRealLeagueOptions: () => authorizedRequest<RealOptions>("/v1/sim/real-leagues/options"),
  createRealLeague: async (body: SimLobbyCreateBody & { birth_month?: number; birth_year?: number }) =>
    realEnvelope(await authorizedRequest<RealEnvelope>("/v1/sim/real-leagues", { method: "POST", jsonBody: body })),
  listMyRealLeagues: () => authorizedRequest<RealEnvelope>("/v1/sim/real-leagues/mine"),
  listMySimLobbies: () => authorizedRequest<SimLobbyEnvelope>("/v1/sim/lobbies/mine"),
  editSimLobbySettings: (code: string, body: FriendSettingsEditBody) =>
    lobbyCall<FriendEditResponse>(code, "/settings", { method: "POST", jsonBody: body }),
  getSimLobbyDraftQueue: (code: string) => authorizedRequest<FriendQueueResponse>(`${lobbyPath(code)}/draft-queue`),
  putSimLobbyDraftQueue: (code: string, pids: string[]) =>
    authorizedRequest<FriendQueueResponse>(`${lobbyPath(code)}/draft-queue`, { method: "POST", jsonBody: { pids } }),
  getSimPoolPlayers: (params: { q?: string; pos?: string; scoring?: string; ids?: string[]; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams({ sort: "adp", page: String(params.page ?? 1), page_size: String(params.pageSize ?? 25), scoring: params.scoring ?? "ppr" });
    if (params.q) qs.set("q", params.q);
    if (params.pos) qs.set("pos", params.pos);
    if (params.ids?.length) qs.set("ids", params.ids.join(","));
    return authorizedRequest<FriendPoolResponse>(`/v1/sim/preview/players?${qs.toString()}`);
  },
  // Shared ("ranked") Fantasy Sim leagues: modules/sim/league_api.py. Off (404) unless SIM_LEAGUES_ENABLED; every other answer is 200 with `ok` and a `reason`.
  getLeagueOptions: () => authorizedRequest<LeagueOptions>("/v1/sim/leagues/options"),
  listMyLeagues: () => authorizedRequest<LeagueListResponse>("/v1/sim/leagues/mine"),
  listOpenLeagues: () => authorizedRequest<LeagueListResponse>("/v1/sim/leagues"),
  getLeagueHome: (id: string) => authorizedRequest<LeagueHomeResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}`),
  // The live draft room of a friend or real league (modules/sim/live_draft.py): 120 reads a minute and 30 writes per 10 seconds per person.
  getLeagueDraftOptions: () => authorizedRequest<DraftOptions>('/v1/sim/leagues/draft/options'),
  getLeagueDraft: (id: string, query = '', signal?: AbortSignal) =>
    authorizedRequest<DraftRoom>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft${query ? `?${query}` : ''}`, { signal }),
  pollLeagueDraft: (id: string, since: number, have: number, signal?: AbortSignal) =>
    authorizedRequest<DraftPoll>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/poll?since=${since}&have=${have}`, { signal }),
  leagueDraftPick: (id: string, pid: string, commandId: string) =>
    authorizedRequest<DraftPickAnswer>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/pick`, { method: 'POST', jsonBody: { command_id: commandId, pid } }),
  leagueDraftQueue: (id: string, pids: string[]) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/queue`, { method: 'POST', jsonBody: { pids } }),
  leagueDraftAuto: (id: string, on: boolean) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/auto`, { method: 'POST', jsonBody: { on } }),
  leagueDraftCommand: (id: string, route: string, body?: Record<string, unknown>) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/${route}`, { method: 'POST', jsonBody: body ?? {} }),
  // Usernames (lib/simUsername.ts). getMyUsername is null when the feature is off or the service is down: the popup is then never asked.
  getMyUsername: async (): Promise<UsernameMe | null> => {
    try {
      const out = await authorizedRequest<UsernameMe>('/v1/sim/usernames/me');
      return out && out.ok ? out : null;
    } catch (error) {
      // Nobody is signed in: not "the service is down" (the gate must not remember that as off).
      if (error instanceof ApiError && error.status === 401) return { ok: false, reason: "no_session" };
      return null;
    }
  },
  checkUsername: (name: string) => authorizedRequest<UsernameCheck>(`/v1/sim/usernames/check?name=${encodeURIComponent(name)}`),
  getUsernameSuggestions: () => authorizedRequest<UsernameSuggestions>("/v1/sim/usernames/suggestions"),
  setUsername: (username: string) => authorizedRequest<UsernameMe>('/v1/sim/usernames/me', { method: 'POST', jsonBody: { username } }),
  reportUsername: (target: { public_id: string } | { league_id: string; team_id: string }, reason: string) =>
    authorizedRequest<{ ok: boolean; reason: string; message?: string }>('/v1/sim/usernames/report', { method: 'POST', jsonBody: { ...target, reason } }),
  joinLeague: (id: string, teamName: string) =>
    authorizedRequest<LeagueJoinResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/join`, { method: "POST", jsonBody: { team_name: teamName } }),
  leaveLeague: (id: string) => authorizedRequest<LeagueEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/leave`, { method: "POST", jsonBody: {} }),
  getLeagueTransactions: (id: string) => authorizedRequest<WaiverLog>(`/v1/sim/leagues/${encodeURIComponent(id)}/transactions`),
  getLeagueLineup: (id: string) => authorizedRequest<LeagueLineupResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/lineup`),
  getLeagueFreeAgents: (id: string, q: { q?: string; pos?: string; page?: number; pageSize?: number }) => {
    const params = new URLSearchParams();
    if (q.q) params.set("q", q.q);
    if (q.pos) params.set("pos", q.pos);
    params.set("page", String(q.page ?? 1));
    params.set("page_size", String(q.pageSize ?? 25));
    return authorizedRequest<LeagueFreeAgentsResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/free-agents?${params.toString()}`);
  },
  sendLeagueCommand: (id: string, body: Record<string, unknown>) =>
    authorizedRequest<LeagueCommandResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/commands`, { method: "POST", jsonBody: body }),
  reportLeagueName: (id: string, teamId: string, reason: string) =>
    authorizedRequest<LeagueEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/report-name`, { method: "POST", jsonBody: { team_id: teamId, reason } }),
  // Quick reactions (modules/sim/league_api.py): a 404 means the feature is off. `reactionId` null takes the reaction back.
  sendLeagueReaction: (id: string, week: number, reactionId: string | null) =>
    authorizedRequest<ReactionsResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/reactions`, { method: 'POST', jsonBody: { week, reaction_id: reactionId } }),
  setLeagueReactionsMuted: (muted: boolean) =>
    authorizedRequest<ReactionsResponse>('/v1/sim/leagues/reactions/mute', { method: 'POST', jsonBody: { muted } }),
  // Commissioner tools of a friend league (modules/sim/friend_commissioner.py): `route` is lib/simFriendCommissioner.ts commissionerRoute(). Every answer is 200 with `ok` and a `reason`.
  commissionerAction: (id: string, route: string, body?: object) =>
    authorizedRequest<CommissionerResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/commissioner/${route}`, { method: 'POST', jsonBody: body ?? {} }),
  // The same tools before the start: the lobby's commissioner block, one tool call (`route` as above; the code stands in for the id) and a person's own team name.
  getLobbyCommissioner: (code: string) => authorizedRequest<LobbyCommissionerResponse>(`${lobbyPath(code)}/commissioner`),
  lobbyCommissionerAction: (code: string, route: string, body?: object) =>
    authorizedRequest<CommissionerResponse>(`${lobbyPath(code)}/commissioner/${route}`, { method: 'POST', jsonBody: body ?? {} }),
  setSimLobbyTeamName: (code: string, teamName: string) =>
    authorizedRequest<{ ok: boolean; reason: string; message?: string; team_name?: string }>(`${lobbyPath(code)}/team-name`, { method: 'POST', jsonBody: { team_name: teamName } }),
  // Trades between two people in a friend league (modules/sim/friend_trades.py): `route` is lib/simFriendTrades.ts tradeRoute(). Every answer is 200 with `ok` and a `reason`.
  getLeagueTrades: (id: string, partner?: string) =>
    authorizedRequest<TradeCentre>(`/v1/sim/leagues/${encodeURIComponent(id)}/trades${partner ? `?partner=${encodeURIComponent(partner)}` : ''}`),
  tradeAction: (id: string, route: string, body: object) =>
    authorizedRequest<TradeResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/trades/${route}`, { method: 'POST', jsonBody: body }),
  // League chat (modules/sim/league_chat.py, lib/simChat.ts): a 404 means the feature is off. Every answer is 200 with `ok` and a `reason`; message text is never logged.
  getLeagueChat: (id: string, q: { before?: number; since?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (q.before) params.set('before', String(q.before));
    if (q.since !== undefined) params.set('since', String(q.since));
    if (q.limit) params.set('limit', String(q.limit));
    const qs = params.toString();
    return authorizedRequest<ChatReadResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat${qs ? `?${qs}` : ''}`);
  },
  sendLeagueChat: (id: string, text: string, commandId: string) =>
    authorizedRequest<ChatSendResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat`, { method: 'POST', jsonBody: { text, command_id: commandId } }),
  markLeagueChatRead: (id: string, upTo: number) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/read`, { method: 'POST', jsonBody: { up_to: upTo } }),
  chatMessageAction: (id: string, messageId: number, action: 'delete' | 'report' | 'block', reason?: string) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/${messageId}/${action}`, { method: 'POST', jsonBody: action === 'report' ? { reason } : {} }),
  muteLeagueChat: (id: string, teamId: string, muted: boolean) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/mute`, { method: 'POST', jsonBody: { team_id: teamId, muted } }),
  setLeagueChatOff: (id: string, off: boolean) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/prefs`, { method: 'POST', jsonBody: { off } }),
  setAllChatsOff: (off: boolean) => authorizedRequest<ChatEnvelope>('/v1/sim/chat/prefs', { method: 'POST', jsonBody: { off } }),
  getChatTerms: () => authorizedRequest<ChatTermsResponse>('/v1/sim/chat/terms'),
  acceptChatTerms: (version: string, birth?: { birth_month: number; birth_year: number } | null) => authorizedRequest<ChatTermsResponse>('/v1/sim/chat/terms/accept', { method: 'POST', jsonBody: { version, ...(birth ?? {}) } }),
  getChatBlocks: () => authorizedRequest<ChatBlocksResponse>('/v1/sim/chat/blocks'),
  unblockChat: (blockId: number) => authorizedRequest<ChatEnvelope>(`/v1/sim/chat/blocks/${blockId}/remove`, { method: 'POST', jsonBody: {} }),
  // Daily Season (modules/sim/daily_api.py): a 404 means the feature is off; start is safe to repeat (the same game comes back).
  getDaily: () => authorizedRequest<DailyTodayResponse>("/v1/sim/daily"),
  startDaily: () => authorizedRequest<DailyTodayResponse>("/v1/sim/daily/start", { method: "POST", jsonBody: {} }),
  getDailyBoard: (which: DailyWhich, page = 1) => authorizedRequest<DailyBoardResponse>(`/v1/sim/daily/leaderboard?which=${which}&page=${page}`),
  // The Gauntlet (modules/sim/gauntlet_views.py): a 404 means the feature is off, `gauntlet_unavailable` means its tables are missing. Writes are safe to repeat.
  getGauntlet: () => authorizedRequest<GauntletStateResponse>("/v1/sim/gauntlet"),
  enterGauntlet: (teamName: string) => authorizedRequest<GauntletEnterResponse>("/v1/sim/gauntlet/enter", { method: "POST", jsonBody: teamName ? { team_name: teamName } : {} }),
  leaveGauntlet: () => authorizedRequest<GauntletLeaveResponse>("/v1/sim/gauntlet/leave", { method: "POST", jsonBody: {} }),
  getGauntletNight: (night: number, page = 1, pageSize = 25) => authorizedRequest<GauntletNightResponse>(`/v1/sim/gauntlet/night/${night}?page=${page}&page_size=${pageSize}`),
  getGauntletResults: () => authorizedRequest<GauntletResultsResponse>("/v1/sim/gauntlet/results"),
  getLeagueRank: () => authorizedRequest<MyRankResponse>("/v1/sim/leagues/rank"),
  getLeagueLeaderboard: (scope: BoardScope, page = 1, pageSize = 25) =>
    authorizedRequest<LeaderboardResponse>(`/v1/sim/leagues/leaderboard?scope=${scope}&page=${page}&page_size=${pageSize}`),
  getLeagueProfile: (publicId: string) => authorizedRequest<ProfileResponse>(`/v1/sim/leagues/profile/${encodeURIComponent(publicId)}`),
  getCardStyles: () => authorizedRequest<CardStylesResponse>("/v1/sim/leagues/card-styles"),
  setCardStyle: (styleId: string) => authorizedRequest<CardStylesResponse>("/v1/sim/leagues/card-styles", { method: "POST", jsonBody: { style_id: styleId } }),
  reportLeagueProfileName: (publicId: string, reason: string) =>
    authorizedRequest<LeagueEnvelope>(`/v1/sim/leagues/profile/${encodeURIComponent(publicId)}/report-name`, { method: "POST", jsonBody: { reason } }),
  // Friends leagues (the beginner path): modules/sim/friends.py. Every answer is 200 with `ok` and a `reason`; production answers
  // `friend_leagues_unavailable` until the feature is on, and the screens then show nothing new.
  getFriendOptions: () => authorizedRequest<FriendOptions>("/v1/sim/friend-leagues/options"),
  getMyFriendLeagues: () => authorizedRequest<FriendEnvelope>("/v1/sim/friend-leagues/mine"),
  joinFriendLeague: (code: string, body: { team_name?: string; fav_team?: string }) =>
    authorizedRequest<FriendEnvelope>(`/v1/sim/friend-leagues/${encodeURIComponent(code)}/join`, { method: "POST", jsonBody: body }),
  // Only the month and year are sent. The server stores the result (13 or older, or not), never the birthday.
  postAgeCheck: (body: { birth_month: number; birth_year: number }) => authorizedRequest<AgeCheckEnvelope>("/v1/sim/age-check", { method: "POST", jsonBody: body }),
  getLearnProgress: () => authorizedRequest<LearnProgressEnvelope>("/v1/sim/learn-progress"),
  putLearnProgress: (lessonKey: string) => authorizedRequest<LearnProgressEnvelope>("/v1/sim/learn-progress", { method: "PUT", jsonBody: { lesson_key: lessonKey } }),
  // The logged-out invite page: no sign-in, rate limited per address by the server. Never throws; a failure is a reason.
  previewFriendLeague: async (code: string): Promise<FriendPreview> => {
    try {
      const response = await fetch(`${env.apiBaseUrl}/v1/sim/friend-leagues/preview/${encodeURIComponent(code)}`);
      return previewAnswer(response.status, await response.json().catch(() => null));
    } catch {
      return { ok: false, reason: "network" };
    }
  },
  // Friends list (modules/sim/friends*.py, lib/simFriends.ts): a 404 means the feature is off, `friends_unavailable` means its tables are missing.
  getFriendsPage: (page = 1) => authorizedRequest<FriendsPageResponse>(`/v1/sim/friends?page=${page}&page_size=25`),
  getFriendsCount: () => authorizedRequest<FriendsCountResponse>("/v1/sim/friends/count"),
  getFriendPerson: (username: string) => authorizedRequest<PersonCardResponse>(`/v1/sim/friends/person?username=${encodeURIComponent(username)}`),
  getFriendBlocks: () => authorizedRequest<BlocksResponse>("/v1/sim/friends/blocks"),
  unblockFriend: (id: number) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/blocks/remove", { method: "POST", jsonBody: { id } }),
  reportFriendName: (username: string, reason: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/report", { method: "POST", jsonBody: { username, reason } }),
  getSocialChats: () => authorizedRequest<SocialChatsResponse>("/v1/sim/social/chats"),
  findFriend: (username: string) => authorizedRequest<FriendFindResponse>(`/v1/sim/friends/find?username=${encodeURIComponent(username)}`),
  sendFriendRequest: (username: string, commandId: string) =>
    authorizedRequest<FriendSendResponse>("/v1/sim/friends/requests", { method: "POST", jsonBody: { username, command_id: commandId } }),
  acceptFriendRequest: (username: string) => authorizedRequest<FriendSendResponse>("/v1/sim/friends/requests/accept", { method: "POST", jsonBody: { username } }),
  declineFriendRequest: (username: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/requests/decline", { method: "POST", jsonBody: { username } }),
  cancelFriendRequest: (username: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/requests/cancel", { method: "POST", jsonBody: { username } }),
  removeFriend: (username: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/remove", { method: "POST", jsonBody: { username } }),
  blockFriend: (username: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/block", { method: "POST", jsonBody: { username } }),
  setFriendSettings: (allowRequests: boolean) =>
    authorizedRequest<FriendsEnvelope & { allow_requests?: boolean }>("/v1/sim/friends/settings", { method: "POST", jsonBody: { allow_requests: allowRequests } }),
  resetFriendLink: () => authorizedRequest<FriendsEnvelope & { link?: { token: string; path: string } }>("/v1/sim/friends/link/reset", { method: "POST", jsonBody: {} }),
  getFriendLink: (token: string) => authorizedRequest<FriendLinkResponse>(`/v1/sim/friends/link/${encodeURIComponent(token)}`),
  addFriendByLink: (token: string, commandId: string) =>
    authorizedRequest<FriendSendResponse>(`/v1/sim/friends/link/${encodeURIComponent(token)}/add`, { method: "POST", jsonBody: { command_id: commandId } }),
  getFriendSuggestions: () => authorizedRequest<FriendSuggestionsResponse>("/v1/sim/friends/suggestions"),
  hideFriendSuggestion: (username: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/suggestions/hide", { method: "POST", jsonBody: { username } }),
  postFriendsAge: (body: { birth_month: number; birth_year: number }) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/age", { method: "POST", jsonBody: body }),
  getFriendInviteSheet: (code: string) => authorizedRequest<InviteSheetResponse>(`/v1/sim/friends/invite-sheet/${encodeURIComponent(code)}`),
  sendFriendInvites: (code: string, usernames: string[], commandId: string) =>
    authorizedRequest<InviteSendResponse>("/v1/sim/friends/invites", { method: "POST", jsonBody: { code, usernames, command_id: commandId } }),
  declineFriendInvite: (code: string) => authorizedRequest<FriendsEnvelope>("/v1/sim/friends/invites/decline", { method: "POST", jsonBody: { code } }),
  // The signed-out invite card of a Fantasy Sim league (lib/simInvite.ts): no sign-in, the server limits it per address. Never throws.
  previewSimInvite: async (code: string): Promise<SimInvitePreview> => {
    try {
      const response = await fetch(`${env.apiBaseUrl}/v1/sim/lobbies/preview/${encodeURIComponent(code)}`);
      return invitePreviewAnswer(response.status, await response.json().catch(() => null));
    } catch {
      return { ok: false, reason: 'network' };
    }
  },
  getSimGameOptions: () => authorizedRequest<SimGameTypes.SimGameOptionsResponse>("/v1/sim/games/options"),
  getSimLeagueTeams: (leagueId: string) =>
    authorizedRequest<SimGameTypes.SimLeagueTeamsResponse>(`/v1/sim/games/league-teams?league_id=${encodeURIComponent(leagueId)}`),
  listSimGames: () => authorizedRequest<SimGameTypes.SimGameEnvelope & { games?: SimGameTypes.SimGameLite[]; max_games?: number }>("/v1/sim/games"),
  createSimGame: (body: SimGameTypes.SimGameCreateBody) =>
    authorizedRequest<SimGameTypes.SimGameResponse>("/v1/sim/games", { method: "POST", jsonBody: body }),
  getSimGame: (gameId: string) => authorizedRequest<SimGameTypes.SimGameResponse>(simBase(gameId)),
  deleteSimGame: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimGameEnvelope>(`/v1/sim/games/${encodeURIComponent(gameId)}`, { method: "DELETE" }),
  getSimDraft: (gameId: string, query: string, signal?: AbortSignal) =>
    authorizedRequest<SimGameTypes.SimDraftResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/draft?${query}`, { signal }),
  simDraftPick: (gameId: string, playerId: string, pickNo?: number) =>
    authorizedRequest<SimGameTypes.SimDraftPickResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/draft/pick`, { method: "POST", jsonBody: pickNo != null ? { player_id: playerId, pick_no: pickNo } : { player_id: playerId } }),
  /** No options: auto-pick the rest of the draft. `once` is AUTO DRAFT / an expired clock: just the pick on the clock (queue first, then `mode`). */
  simDraftAuto: (gameId: string, opts?: { mode?: "team" | "value"; once?: boolean; pickNo?: number }) =>
    authorizedRequest<SimGameTypes.SimDraftPickResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/draft/auto`, {
      method: "POST",
      jsonBody: opts ? { mode: opts.mode ?? "team", once: opts.once ?? false, ...(opts.pickNo != null ? { pick_no: opts.pickNo } : {}) } : {},
    }),
  /** Save the Auto draft choice (switch and mode) with the game. The same value twice changes nothing. */
  putSimDraftAutoSetting: (gameId: string, setting: SimGameTypes.SimDraftAutoSetting) =>
    authorizedRequest<SimGameTypes.SimGameEnvelope & { auto_draft?: SimGameTypes.SimDraftAutoSetting }>(`/v1/sim/games/${encodeURIComponent(gameId)}/draft/auto-draft`, { method: "PUT", jsonBody: setting }),
  putSimDraftQueue: (gameId: string, playerIds: string[]) =>
    authorizedRequest<SimGameTypes.SimGameEnvelope & { queue?: string[] }>(`/v1/sim/games/${encodeURIComponent(gameId)}/draft/queue`, { method: "PUT", jsonBody: { player_ids: playerIds } }),
  getSimGamePlayers: (gameId: string, query: string, signal?: AbortSignal) =>
    authorizedRequest<SimGameTypes.SimGamePlayersResponse>(`${simBase(gameId)}/players?${query}`, { signal }),
  getSimGamePlayer: (gameId: string, playerId: string) =>
    authorizedRequest<SimGameTypes.SimPlayerDetailResponse>(`${simBase(gameId)}/players/${encodeURIComponent(playerId)}`),
  getSimPlayerHistory: (gameId: string, playerId: string) =>
    authorizedRequest<SimGameTypes.SimPlayerHistoryResponse>(`${simBase(gameId)}/players/${encodeURIComponent(playerId)}/history`),
  getSimTeamHistory: (gameId: string, teamId: string) =>
    authorizedRequest<SimGameTypes.SimTeamHistoryResponse>(`${simBase(gameId)}/teams/${encodeURIComponent(teamId)}/history`),
  getSimGameTeam: (gameId: string, teamId: string) =>
    authorizedRequest<SimGameTypes.SimTeamRosterResponse>(`${simBase(gameId)}/teams/${encodeURIComponent(teamId)}`),
  getSimHome: (gameId: string) => authorizedRequest<SimGameTypes.SimHomeResponse>(`${simBase(gameId)}/home`),
  getSimLineup: (gameId: string) => authorizedRequest<SimGameTypes.SimLineupResponse>(`${simBase(gameId)}/lineup`),
  putSimLineup: (gameId: string, body: { slots: { slot: SimGameTypes.SimSlot; player_id: string | null }[] }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).putLineup(body)
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/lineup`, { method: "PUT", jsonBody: body });
  },
  setSimAutoManage: (gameId: string, on: boolean) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? Promise.resolve(simLeagueWrites(authorizedRequest, league).notAvailable())
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/auto-manage`, { method: 'PUT', jsonBody: { on } });
  },
  /** Autosub: the solo game's own switch (a friends league sets its own in My team settings). */
  setSimAutosub: (gameId: string, on: boolean) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? Promise.resolve(simLeagueWrites(authorizedRequest, league).notAvailable())
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/autosub`, { method: "PUT", jsonBody: { on } });
  },
  /** Autosub: the bench player (null: automatic) who fills in for one starter. */
  putSimBackup: (gameId: string, body: { starter: string; backup: string | null }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).setBackup(body)
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/backup`, { method: "PUT", jsonBody: body });
  },
  autoSimLineup: (gameId: string) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).autoLineup()
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/lineup/auto`, { method: "POST", jsonBody: {} });
  },
  claimSimWaiver: (gameId: string, body: { add: string; drop: string | null; start_slot: SimGameTypes.SimSlot | null; bid?: number }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).claim(body)
      : authorizedRequest<SimGameTypes.SimWaiverResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/waivers`, { method: "POST", jsonBody: body });
  },
  // A real league's free pickup (the player joins now). A solo game and a simulated league never call it.
  pickupSimPlayer: (gameId: string, body: { add: string; drop: string | null; start_slot: SimGameTypes.SimSlot | null }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).pickup(body)
      : Promise.resolve<SimGameTypes.SimWaiverResponse>({ ok: true, reason: "not_available", message: "Free pickups are only in real NFL leagues.", is_premium: true, upsell: null, preview: null });
  },
  cancelSimWaiver: (gameId: string, claimId: string) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).cancelClaim(claimId)
      : authorizedRequest<SimGameTypes.SimWaiverResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/waivers/${encodeURIComponent(claimId)}`, { method: "DELETE" });
  },
  cutSimPlayer: (gameId: string, playerId: string) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueWrites(authorizedRequest, league).cut(playerId)
      : authorizedRequest<SimGameTypes.SimCutResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/cut`, { method: "POST", jsonBody: { player_id: playerId } });
  },
  previewSimTrade: (gameId: string, body: { partner: string; give: string[]; get: string[] }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueTrades(authorizedRequest, league).preview(body)
      : authorizedRequest<SimGameTypes.SimTradeResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/trades/preview`, { method: "POST", jsonBody: body });
  },
  // In a shared league this is the league's own offer route: it answers `queued` (answered later), never an executed trade.
  sendSimTrade: (gameId: string, body: { partner: string; give: string[]; get: string[]; drops?: string[]; counter_of?: string }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueTrades(authorizedRequest, league).send(body)
      : authorizedRequest<SimGameTypes.SimTradeResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/trades`, { method: "POST", jsonBody: body });
  },
  getSimNotifications: (gameId: string, since: number) =>
    authorizedRequest<SimNotificationsResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/notifications?since=${Math.max(0, Math.floor(since))}`),
  getSimInbox: (gameId: string) => {
    const league = simLeagueIdOf(gameId);
    return league ? simLeagueTrades(authorizedRequest, league).inbox() : authorizedRequest<SimGameTypes.SimInboxResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/inbox`);
  },
  respondSimInbox: (gameId: string, itemId: string, action: "accept" | "decline", room?: { make_room: string; make_room_to: SimGameTypes.SimMakeRoomTo }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueTrades(authorizedRequest, league).respond(itemId, action, room)
      : authorizedRequest<SimGameTypes.SimInboxResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/inbox/${encodeURIComponent(itemId)}/respond`, { method: "POST", jsonBody: room ? { action, ...room } : { action } });
  },
  advanceSimGame: (gameId: string, week: number) =>
    authorizedRequest<SimGameTypes.SimAdvanceResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/advance`, { method: "POST", jsonBody: { week } }),
  getSimToOptions: (gameId: string) => authorizedRequest<SimGameTypes.SimToOptionsResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/sim-to/options`),
  simToGame: (gameId: string, body: { target: SimGameTypes.SimToTarget; weeks?: number; auto_set?: boolean; force_first?: boolean; stops?: SimGameTypes.SimToStops }) =>
    authorizedRequest<SimGameTypes.SimToResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/sim-to`, { method: "POST", jsonBody: body }),
  undoSimTo: (gameId: string, fromSeq: number) =>
    authorizedRequest<SimGameTypes.SimGameResponse & { undone?: boolean }>(`/v1/sim/games/${encodeURIComponent(gameId)}/undo-sim`, { method: "POST", jsonBody: { from_seq: fromSeq } }),
  realismUpgradeSimGame: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimRealismResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/realism-upgrade`, { method: "POST", jsonBody: {} }),
  revertSimWeek: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimGameResponse & { reverted?: number }>(`/v1/sim/games/${encodeURIComponent(gameId)}/revert-week`, { method: "POST", jsonBody: {} }),
  getSimLeague: (gameId: string) => authorizedRequest<SimGameTypes.SimLeagueResponse>(`${simBase(gameId)}/league`),
  getSimBlock: (gameId: string) => {
    const league = simLeagueIdOf(gameId);
    return league ? simLeagueTrades(authorizedRequest, league).block() : authorizedRequest<SimGameTypes.SimBlockResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/block`);
  },
  putSimBlock: (gameId: string, body: { asset_id: string; on: boolean; looking_for?: SimGameTypes.SimPos | null }) => {
    const league = simLeagueIdOf(gameId);
    return league
      ? simLeagueTrades(authorizedRequest, league).putBlock(body)
      : authorizedRequest<SimGameTypes.SimBlockResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/block`, { method: "PUT", jsonBody: body });
  },
  getSimLeagueRosters: (gameId: string) => authorizedRequest<SimGameTypes.SimLeagueRostersResponse>(`${simBase(gameId)}/league/rosters`),
  getSimGameResult: (gameId: string) => authorizedRequest<SimGameTypes.SimGameResultResponse>(`${simBase(gameId)}/result`),
  // A played week's recap on demand (a shared league's, caps.can_recap): a solo game gets its recaps back from Advance instead.
  getSimGameRecap: (gameId: string, week?: number) =>
    authorizedRequest<{ ok?: boolean; reason?: string; recap?: SimGameTypes.SimWeekRecap | null }>(`${simBase(gameId)}/recap${week ? `?week=${week}` : ''}`),
  // Season Wrapped: the card deck (see lib/wrapped.ts normalizeWrappedDeck). Sim: complete or so-far; real league: season end or so-far.
  // Draft & Watch report card (see lib/simWatch.ts normalizeWatchReport).
  getSimWatchReport: (gameId: string) => authorizedRequest<{ report?: unknown; reason?: string; is_premium?: boolean }>(`/v1/sim/games/${encodeURIComponent(gameId)}/watch-report`),
  getSimGameWrapped: (gameId: string) => authorizedRequest<{ wrapped?: unknown; reason?: string }>(`${simBase(gameId)}/wrapped`),
  getLeagueWrapped: (leagueId: string) => authorizedRequest<{ wrapped?: unknown; reason?: string }>(`/v1/leagues/${encodeURIComponent(leagueId)}/wrapped`),
  // Dynasty mode and IR / taxi squads (game engine 1.2.0).
  getSimPicks: (gameId: string) => authorizedRequest<SimGameTypes.SimPicksResponse>(simDynastyPaths(gameId).picks),
  getSimDraftTradeAssets: (gameId: string) => sharedDraftTradeAssets(gameId, () => authorizedRequest<SimGameTypes.SimDraftTradeAssetsResponse>(`${simBase(gameId)}/draft/trade-assets`)),
  moveSimPlayer: (gameId: string, body: { player_id: string; to: SimGameTypes.SimReserveMoveTo; make_room?: string; make_room_to?: SimGameTypes.SimMakeRoomTo }) =>
    authorizedRequest<SimGameTypes.SimLineupResponse>(simDynastyPaths(gameId).rosterMove, { method: "POST", jsonBody: body }),
  getSimOffseason: (gameId: string, pos?: string) =>
    authorizedRequest<SimGameTypes.SimOffseasonResponse>(simDynastyPaths(gameId).offseason(pos)),
  startSimRookieDraft: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimOffseasonResponse>(simDynastyPaths(gameId).rookieDraftStart, { method: "POST", jsonBody: {} }),
  pickSimRookie: (gameId: string, playerId: string) =>
    authorizedRequest<SimGameTypes.SimOffseasonResponse>(simDynastyPaths(gameId).rookieDraftPick, { method: "POST", jsonBody: { player_id: playerId } }),
  autoSimRookieDraft: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimOffseasonResponse>(simDynastyPaths(gameId).rookieDraftAuto, { method: "POST", jsonBody: {} }),
  startSimSeason: (gameId: string) =>
    authorizedRequest<SimGameTypes.SimGameResponse>(simDynastyPaths(gameId).startSeason, { method: "POST", jsonBody: {} }),
  getSimDynasty: (gameId: string) => authorizedRequest<SimGameTypes.SimDynastyResponse>(simDynastyPaths(gameId).dynasty),
  getLeagueDraftCenter: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<DraftCenterResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/draft-center${query ? `?${query}` : ''}`,
    );
  },
  getLeagueMyTeam: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<MyTeamResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/my-team${query ? `?${query}` : ''}`,
    );
  },
  getLeagueMyTeamNeeds: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<MyTeamNeedsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/my-team-needs${query ? `?${query}` : ''}`,
    );
  },
  getLeagueGuillotine: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<GuillotineResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/guillotine${query ? `?${query}` : ''}`,
    );
  },
  setLeagueType: (leagueId: string, leagueType: 'guillotine' | 'standard' | 'auto') =>
    authorizedPost<{ ok: boolean; league_type: string | null }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/league-type`,
      { league_type: leagueType },
    ),
  getLeagueKeepers: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<KeepersResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/keepers${query ? `?${query}` : ''}`,
    );
  },
  setKeeperRoundPenalty: (leagueId: string, roundPenalty: number) =>
    authorizedPost<{ ok: boolean; round_penalty: number }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/keeper-settings`,
      { round_penalty: roundPenalty },
    ),
  getLiveActivity: (leagueId: string) =>
    authorizedFetch<LiveActivitySnapshot>(`/v1/leagues/${encodeURIComponent(leagueId)}/live-activity`),
  getLeagueMatchup: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<MatchupResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/matchup${query ? `?${query}` : ''}`,
    );
  },
  postMatchupWhatIf: (
    leagueId: string,
    body: { lineup: MatchupWhatIfSlot[]; edit_index?: number | null; lens: ValuationLens },
  ) => authorizedPost<MatchupWhatIfResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/matchup/what-if`, body),
  getLeagueIdpValues: (leagueId: string, options: { includeBelow?: boolean } = {}) =>
    authorizedFetch<LeagueIdpValuesResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/idp/values${options.includeBelow ? '?include_below=true' : ''}`,
    ),
  getLeagueRankings: (leagueId: string, options: { lens: ValuationLens; limit?: number }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    params.set('limit', String(options?.limit ?? 300));
    return authorizedFetch<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/rankings?${params.toString()}`,
    ).then(normalizeLeagueRankings);
  },
  // Name search over the FULL valued pool (not the top-300 rankings window) so a
  // low-value rookie/backup is still findable. Same row shape as getLeagueRankings.
  searchLeaguePlayers: (leagueId: string, query: string, options: { lens: ValuationLens; limit?: number; availableOnly?: boolean }) => {
    const params = new URLSearchParams();
    params.set('q', query);
    if (options?.availableOnly) params.set('available_only', 'true');
    if (options?.lens) params.set('lens', options.lens);
    params.set('limit', String(options?.limit ?? 25));
    return authorizedFetch<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/players/search?${params.toString()}`,
    ).then(normalizeLeagueRankings);
  },
  // Exact id lookup over the same full pool (max 25 ids, request order, unknown
  // ids omitted), for ids that arrive via deep links/prefills and may be ranked
  // below the getLeagueRankings window. Same row shape as searchLeaguePlayers.
  getLeaguePlayersByIds: (leagueId: string, ids: string[], options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    params.set('ids', ids.join(','));
    if (options?.lens) params.set('lens', options.lens);
    return authorizedFetch<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/players/search?${params.toString()}`,
    ).then(normalizeLeagueRankings);
  },
  getPlayerRankInLeague: (leagueId: string, playerId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<{ ok: true; player: RankedPlayer | null }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/players/${encodeURIComponent(playerId)}/rank${query ? `?${query}` : ''}`,
    );
  },
  getLeagueWaivers: (leagueId: string, options: { lens: ValuationLens; limit?: number }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    if (options?.limit) params.set('limit', String(options.limit));
    return authorizedFetch<WaiversResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/waivers?${params.toString()}`,
    );
  },
  getNews: (limit = 30) => authorizedFetch<NewsResponse>(`/v1/news?limit=${limit}`),
  getPlayerDepthChart: (playerId: string) =>
    authorizedFetch<import('./playerDepthInjury').DepthChartData>(`/v1/players/${encodeURIComponent(playerId)}/depth-chart`),
  getPlayerInjuryHistory: (playerId: string) =>
    authorizedFetch<import('./playerDepthInjury').InjuryRecordData>(`/v1/players/${encodeURIComponent(playerId)}/injury-history`),
  getPlayerNews: (playerId: string, limit = 5, options?: { offset?: number; groupDuplicates?: boolean }) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (options?.offset) params.set('offset', String(options.offset));
    if (options?.groupDuplicates) params.set('group_duplicates', 'true');
    return authorizedFetch<PlayerNewsResponse>(`/v1/players/${encodeURIComponent(playerId)}/news?${params.toString()}`);
  },
  getLeagueHistory: (leagueId: string, seasonLeagueId?: string) =>
    authorizedFetch<HistoryResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/history${seasonLeagueId ? `?season_league_id=${encodeURIComponent(seasonLeagueId)}` : ''}`,
    ),
  getLeagueStorylines: (leagueId: string) =>
    authorizedFetch<StorylinesResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/storylines`),
  getLeagueRecap: (leagueId: string, options?: { week?: number; me?: boolean }) => {
    const params = new URLSearchParams();
    if (options?.week != null) params.set('week', String(options.week));
    if (options?.me) params.set('me', 'true');
    const query = params.toString();
    return authorizedFetch<RecapResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/recap${query ? `?${query}` : ''}`,
    );
  },
  getLeagueRoundup: (leagueId: string, options?: { week?: number }) =>
    authorizedFetch<RoundupResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/roundup${options?.week != null ? `?week=${options.week}` : ''}`,
    ),
  // `deferTradeIdeas` is the progressive first call: same payload minus the
  // (expensive) Top Trade Opportunity tile. Follow it with the plain call.
  getLeagueDashboard: (leagueId: string, options: { lens: ValuationLens; deferTradeIdeas?: boolean }) =>
    authorizedFetch<DashboardResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/dashboard?lens=${encodeURIComponent(options.lens)}${options.deferTradeIdeas ? '&defer_trade_ideas=true' : ''}`,
    ),
  // "Guess the Player" mini-game (coridian_, 2026-10-19) — league-
  // independent, one shared daily pick for every signed-in user, so it
  // doesn't take a leagueId the way getLeagueDashboard does.
  getGuessThePlayer: () => authorizedFetch<GuessThePlayerResponse>('/v1/guess-the-player'),
  answerGuessThePlayer: (pickId: string, playerId: string) =>
    authorizedPost<GuessThePlayerAnswerResponse>('/v1/guess-the-player/answer', {
      pick_id: pickId,
      player_id: playerId,
    }),
  // "Who is who?" name-match mini-game (coridian_, 2026-10-19) — a second,
  // distinct daily mini-game alongside Guess the Player above, with its
  // own daily pick and its own streak.
  getGuessThePlayerNameMatch: () =>
    authorizedFetch<GuessThePlayerNameMatchResponse>('/v1/guess-the-player/name-match'),
  answerGuessThePlayerNameMatch: (pickId: string, famousSlot: string) =>
    authorizedPost<GuessThePlayerNameMatchAnswerResponse>('/v1/guess-the-player/name-match/answer', {
      pick_id: pickId,
      famous_slot: famousSlot,
    }),
  /** Cross-league Portfolio — one row per saved league (Premium). */
  getPortfolio: () => authorizedFetch<PortfolioResponse>('/v1/portfolio'),
  /** Progressive Portfolio: the cheap index first, then one request per
   * saved league (fired concurrently) so each row paints as soon as its own
   * summary is ready instead of after the slowest league's. */
  getPortfolioIndex: (signal?: AbortSignal) =>
    authorizedFetch<PortfolioIndexResponse>('/v1/portfolio/leagues', signal),
  /** Player exposure across saved leagues (Pro). */
  getPortfolioExposure: () => authorizedFetch<PortfolioExposureResponse>('/v1/portfolio/exposure'),
  /** `deferSignals` asks for the headline-first row (no trade-idea search); the
   * server answers complete anyway when the full row is already cached. */
  getPortfolioLeague: (leagueId: string, signal?: AbortSignal, deferSignals = false) =>
    authorizedFetch<PortfolioLeagueResponse>(
      `/v1/portfolio/leagues/${encodeURIComponent(leagueId)}${deferSignals ? '?signals=defer' : ''}`,
      signal,
    ),
  /** "All leagues at a glance" cards for the My Leagues screen (Premium).
   * Server-cached per league for a few minutes (cache_ttl_seconds). */
  getLeaguesGlance: () => authorizedFetch<LeaguesGlanceResponse>('/v1/leagues-glance'),
  /** The Desk (app home). Each part may 404 on an older server; lib/deskStore.ts treats that as "not there", never an error. */
  getDeskMoves: () => authorizedFetch<DeskMoves>('/v1/desk/moves'),
  setDeskMoveDone: (moveId: string, done: boolean) =>
    authorizedPost<{ ok: boolean; done?: Record<string, number> }>('/v1/desk/moves/done', { move_id: moveId, done }),
  getDeskLive: () => authorizedFetch<DeskLive>('/v1/desk/live'),
  /** One NFL game's best performers on both teams (names to watch before kickoff). 404 on an older server: the page hides the section. */
  getGameKeyPlayers: (gameId: string) => authorizedFetch<GameKeyPlayers>(`/v1/nfl/games/${encodeURIComponent(gameId)}/key-players`),
  /** `strategy='auto'` lets the server resolve the declared team stance
   * (same mapping as GET /team-stance), so no stance round trip is needed. */
  getTradeHubIdeas: (
    leagueId: string,
    strategy: TeamStrategy | 'auto' = 'retool',
    adUnlocks = 0,
    lens: ValuationLens,
  ) =>
    authorizedFetch<TradeHubResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-hub?strategy=${strategy}&ad_unlocks=${adUnlocks}&lens=${encodeURIComponent(lens)}`,
    ),
  /** Trade Finder — "select these specific players, find who'd want them."
   * Same card shape as Trade Hub (no entitlement gating on this response;
   * this is a fresh, on-demand search rather than the passive board). */
  getTradeFinderIdeas: (
    leagueId: string,
    playerIds: string[],
    strategy: TeamStrategy = 'retool',
    lens: ValuationLens,
    /** Draft picks: `pickIds` are the caller's own DraftPickAsset.pick_id
     * values to offer (a picks-only selection is valid); `returnPicks` keeps
     * only packages that bring a partner pick back. */
    options: { pickIds?: string[]; returnPicks?: boolean; returnPlayers?: boolean } = {},
  ) =>
    authorizedFetch<TradeFinderResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-finder?player_ids=${encodeURIComponent(playerIds.join(','))}&strategy=${strategy}&lens=${encodeURIComponent(lens)}${options.pickIds && options.pickIds.length > 0 ? `&pick_ids=${encodeURIComponent(options.pickIds.join(','))}` : ''}${options.returnPicks ? '&return_picks=true' : ''}${options.returnPlayers ? '&return_players=true' : ''}`,
    ),
  /** "Build an offer": 2-3 built packages to get a player off another team. Pro. */
  getTradeTargetOffers: (leagueId: string, playerId: string, lens: ValuationLens) =>
    authorizedFetch<TradeTargetResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-target?player_id=${encodeURIComponent(playerId)}&strategy=auto&lens=${encodeURIComponent(lens)}`,
    ),
  getAllTrades: (
    leagueId: string,
    options: {
      strategy?: TeamStrategy;
      lens: ValuationLens;
      cursor?: number;
      pageSize?: number;
      shownCount?: number;
      adUnlocks?: number;
    },
  ) => {
    const params = new URLSearchParams({
      strategy: options.strategy ?? 'retool',
      lens: options.lens,
      cursor: String(options.cursor ?? 0),
      page_size: String(options.pageSize ?? 3),
      shown_count: String(options.shownCount ?? 0),
      ad_unlocks: String(options.adUnlocks ?? 0),
    });
    return authorizedFetch<AllTradesResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/all-trades?${params.toString()}`,
    );
  },
  getLeagueAlerts: (leagueId: string, limit = 12) =>
    authorizedFetch<AlertsResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/alerts?limit=${limit}`),
  getPlayerQuickView: (playerId: string, leagueId?: string | null) =>
    authorizedFetch<QuickViewResponse>(`/v1/players/${encodeURIComponent(playerId)}/quick-view${leagueId ? `?league_id=${encodeURIComponent(leagueId)}` : ''}`),
  getPercentileExplorer: (playerId: string, stat: string, pool: 'position' | 'all', full = false) =>
    authorizedFetch<PercentileExplorerResponse>(
      `/v1/players/${encodeURIComponent(playerId)}/percentile-explorer?stat=${encodeURIComponent(stat)}&pool=${pool}${full ? '&full=true' : ''}`,
    ),
  getPlayerAwards: (playerId: string) =>
    authorizedFetch<PlayerAwardsResponse>(`/v1/players/${encodeURIComponent(playerId)}/awards`),
  getPlayerWeeklyStats: (playerId: string, season?: number) => {
    const query = season != null ? `?season=${encodeURIComponent(String(season))}` : '';
    return authorizedFetch<WeeklyStatsResponse>(`/v1/players/${encodeURIComponent(playerId)}/weekly-stats${query}`);
  },
  getPlayerRatingHistory: (playerId: string, days: number = 90) =>
    authorizedFetch<RatingHistoryResponse>(`/v1/players/${encodeURIComponent(playerId)}/rating-history?days=${days}`),
  getPlayerValueSignals: () => authorizedFetch<ValueSignalsResponse>('/v1/players/value-signals'),
  getPlayerCareer: (playerId: string) =>
    authorizedFetch<CareerResponse>(`/v1/players/${encodeURIComponent(playerId)}/career`),
  // With a league the projections are in that league's scoring; without one they are PPR.
  getPlayerSchedule: (playerId: string, leagueId?: string | null) =>
    authorizedFetch<ScheduleResponse>(`/v1/players/${encodeURIComponent(playerId)}/schedule${leagueId ? `?league_id=${encodeURIComponent(leagueId)}` : ''}`),
  // A read: it saves nothing and credits nobody (an invite is redeemed by `redeemReferral`).
  lookupSleeperLeagues: (username: string) => {
    const query = username ? `?username=${encodeURIComponent(username)}` : '';
    return authorizedFetch<SleeperLeagueLookupResponse>(`/v1/sleeper/leagues${query}`);
  },
  // Cap-enforced server-side (free vs. premium) — check `reason === 'at_cap'`
  // and route to the paywall rather than treating it as a failure.
  saveLeague: (input: {
    leagueId: string;
    sleeperUsername?: string;
    leagueName?: string;
    makeDefault?: boolean;
    /** ESPN leagues only: the team the user picked as theirs. */
    rosterId?: string;
    /** All league spots are used: the saved league to remove once this one is verified and saved (one server call). */
    replaceLeagueId?: string;
    /** Imported leagues: the answers to the import step's settings questions (lib/leagueSettingsCheck.ts). */
    settingsAnswers?: Record<string, SettingValue>;
  }) =>
    authorizedPost<SaveLeagueResponse>('/v1/leagues/save', {
      league_id: input.leagueId,
      sleeper_username: input.sleeperUsername ?? '',
      league_name: input.leagueName ?? '',
      make_default: input.makeDefault ?? false,
      roster_id: input.rosterId ?? '',
      ...(input.replaceLeagueId ? { replace_league_id: input.replaceLeagueId } : {}),
      ...(input.settingsAnswers ? { settings_answers: input.settingsAnswers } : {}),
    }),
  /** The league settings check. A 404 or a body without rows (an older server) answers null: show nothing. Other failures throw. */
  getLeagueSettingsCheck: async (leagueId: string): Promise<SettingsCheck | null> => {
    try {
      return usableCheck(await authorizedFetch<unknown>(`/v1/leagues/${encodeURIComponent(leagueId)}/settings-check`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  /** Saves answers (a null clears one) or "not now" (`later`), and answers the fresh check. */
  saveLeagueSettingsCheck: async (
    leagueId: string,
    input: { answers: Record<string, SettingValue | null>; later?: boolean },
  ): Promise<SettingsCheck | null> =>
    usableCheck(
      await authorizedPost<unknown>(`/v1/leagues/${encodeURIComponent(leagueId)}/settings-check`, {
        answers: input.answers,
        later: input.later === true,
      }),
    ),
  getLeagueWarmupStatus: (leagueId: string) =>
    authorizedFetch<import('./leagueWarmup').WarmupStatus>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/warmup-status`,
    ),
  previewImportedLeague: (platform: 'fleaflicker' | 'mfl', leagueId: string, season: number | null) =>
    authorizedPost<EspnLeaguePreviewResponse>('/v1/import/preview', { platform, league_id: leagueId, season }),
  getYahooStatus: () => authorizedFetch<YahooStatusResponse>('/v1/yahoo/status'),
  /** Yahoo's authorize URL for the signed-in user (signed state). 'app' returns to the fantasygmlab://yahoo deep link. */
  startYahooOAuth: (returnTo: 'web' | 'app' = 'app') =>
    authorizedPost<YahooOAuthStartResponse>('/v1/yahoo/oauth/start', { return_to: returnTo }),
  disconnectYahoo: () => authorizedPost<YahooStatusResponse>('/v1/yahoo/disconnect', {}),
  listYahooLeagues: () => authorizedFetch<YahooLeaguesResponse>('/v1/yahoo/leagues'),
  previewYahooLeague: (leagueKey: string) =>
    authorizedPost<EspnLeaguePreviewResponse>('/v1/yahoo/leagues/preview', { league_key: leagueKey }),
  getEspnCredentialStatus: () => authorizedFetch<EspnCredentialsResponse>('/v1/espn/credentials'),
  /** With leagueId + season the server first proves the login on that league and saves nothing if ESPN refuses it. */
  saveEspnCredentials: (input: { espnS2: string; swid: string; leagueId?: string; season?: number }) =>
    authorizedPost<EspnCredentialsResponse>('/v1/espn/credentials', {
      espn_s2: input.espnS2,
      swid: input.swid,
      league_id: input.leagueId ?? '',
      season: input.season ?? 0,
    }),
  deleteEspnCredentials: () => authorizedDelete<EspnCredentialsResponse>('/v1/espn/credentials'),
  previewEspnLeague: (leagueId: string, season: number | null) =>
    authorizedPost<EspnLeaguePreviewResponse>('/v1/espn/leagues/preview', { league_id: leagueId, season }),
  getGmTargets: (leagueId: string) =>
    authorizedFetch<GmTargetsResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets`),
  addGmTarget: (leagueId: string, playerId: string, sourceSurface = 'gm_targets') =>
    authorizedPost<GmTargetMutationResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets`, {
      player_id: playerId,
      source_surface: sourceSurface,
    }),
  removeGmTarget: (leagueId: string, playerId: string) =>
    authorizedDelete<GmTargetMutationResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets/${encodeURIComponent(playerId)}`,
    ),
  setGmTargetUntouchable: (leagueId: string, playerId: string, untouchable: boolean) =>
    authorizedPatch<GmTargetMutationResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets/${encodeURIComponent(playerId)}/untouchable`,
      { untouchable },
    ),
  getCollegeProspects: (query: CollegeProspectsQuery = {}) => authorizedFetch<CollegeProspectsResponse>(collegeProspectsPath(query)).then(normalizeCollegeProspects),
  /** The prospect detail sheet: CFBD stats, weekly log, recruiting, rookie ADP (advanced metrics are Pro, withheld server-side). */
  getProspectProfile: (prospectId: string) =>
    authorizedFetch<ProspectProfileResponse>(`/v1/scouting/prospects/${encodeURIComponent(prospectId)}/profile`).then(normalizeProspectProfile),
  submitScoutingReport: (
    prospectId: string,
    body: { grade: number; round_projection?: number | null; note?: string; anonymous?: boolean },
  ) =>
    authorizedPost<ScoutingMutationResponse>(
      `/v1/scouting/prospects/${encodeURIComponent(prospectId)}/report`,
      body,
    ),
  deleteScoutingReport: (prospectId: string) =>
    authorizedDelete<ScoutingMutationResponse>(
      `/v1/scouting/prospects/${encodeURIComponent(prospectId)}/report`,
    ),
  addProspectToWatchlist: (prospectId: string) =>
    authorizedPost<ScoutingMutationResponse>(
      `/v1/scouting/watchlist/${encodeURIComponent(prospectId)}`,
      {},
    ),
  removeProspectFromWatchlist: (prospectId: string) =>
    authorizedDelete<ScoutingMutationResponse>(
      `/v1/scouting/watchlist/${encodeURIComponent(prospectId)}`,
    ),
  getTeamStance: (leagueId: string) =>
    authorizedFetch<TeamStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/team-stance`),
  setTeamStance: (leagueId: string, stance: TeamStance) =>
    authorizedPost<TeamStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/team-stance`, { stance }),
  // Dashboard direction check-in (modules/direction_checkin.py): whether to ask
  // if the declared Team Situation still fits, and the record of the answer.
  getDirectionCheckin: (leagueId: string) =>
    authorizedFetch<DirectionCheckinResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/direction-checkin`),
  answerDirectionCheckin: (leagueId: string, momentKey: string, action: DirectionCheckinAction) =>
    authorizedPost<DirectionCheckinResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/direction-checkin`, {
      moment_key: momentKey,
      action,
    }),
  getGmPlan: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<GmPlanResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-plan${query ? `?${query}` : ''}`,
    );
  },
  registerPushToken: (expoPushToken: string, platform: string, deviceName = '', timezone = '') =>
    authorizedPost<PushMutationResponse>('/v1/push/register', {
      expo_push_token: expoPushToken,
      platform,
      device_name: deviceName,
      timezone,
    }),
  unregisterPushToken: (expoPushToken: string) =>
    authorizedPost<PushMutationResponse>('/v1/push/unregister', {
      expo_push_token: expoPushToken,
    }),
  getCommunityPreferences: () => authorizedFetch<CommunityPreferencesResponse>('/v1/community/preferences').then(requireSettingsOk),
  updateCommunityPreferences: (optedOut: boolean) =>
    authorizedPost<CommunityPreferencesResponse>('/v1/community/preferences', { opted_out: optedOut }).then(requireSettingsOk),
  /** Same endpoint as web-next's api.removeSavedLeague. Works for any saved
   * league regardless of plan (not Pro-gated, unlike Portfolio). */
  removeSavedLeague: (leagueId: string) =>
    authorizedDelete<{ ok: boolean; reason?: string }>(`/v1/leagues/${encodeURIComponent(leagueId)}/save`),
  /** Twins of web-next's api.archiveSavedLeague / restoreSavedLeague: hide a saved league from Today, lists and the
   * switcher (history kept, provider untouched); both idempotent; 409 "archive not ready" until the column exists. */
  archiveSavedLeague: (leagueId: string) =>
    authorizedPost<{ ok: boolean; reason?: string; archived?: boolean; changed?: boolean }>(`/v1/leagues/${encodeURIComponent(leagueId)}/archive`, {}),
  restoreSavedLeague: (leagueId: string) =>
    authorizedPost<{ ok: boolean; reason?: string; archived?: boolean; changed?: boolean }>(`/v1/leagues/${encodeURIComponent(leagueId)}/restore`, {}),
  /** Same endpoint as web-next's api.linkSleeperUsername. */
  linkSleeperUsername: (sleeperUsername: string) =>
    authorizedPost<{ ok: boolean; sleeper_username?: string; reason?: string }>('/v1/me/link-sleeper', {
      sleeper_username: sleeperUsername,
    }),
  sendTestPush: () => authorizedPost<PushMutationResponse>('/v1/push/test', {}),
  getPushPreferences: () => authorizedFetch<PushPreferencesResponse>('/v1/push/preferences').then(requireSettingsOk),
  updatePushPreference: (category: PushCategory, enabled: boolean) =>
    authorizedPost<PushPreferencesResponse>('/v1/push/preferences', { category, enabled }).then(requireSettingsOk),
  getNotificationPreferences: () =>
    authorizedFetch<NotificationPreferencesResponse>('/v1/notifications/preferences'),
  updateNotificationPreferences: (patch: NotificationPrefsPatch) =>
    authorizedPost<NotificationPreferencesResponse>('/v1/notifications/preferences', { prefs: patch }),
  /** Open metric for a tapped push (data.notification_id). Fire-and-forget. */
  reportNotificationOpened: (notificationId: string) =>
    authorizedPost<{ ok: boolean }>('/v1/notifications/opened', { notification_id: notificationId }),
  getDevicePreferences: () => authorizedFetch<DevicePreferencesResponse>('/v1/preferences'),
  /** Set by the onboarding carousel's last step, same call as web-next's
   * OnboardingCarousel (`api.setExperienceLevel`). */
  setExperienceLevel: (level: ExperienceLevelValue) =>
    authorizedPost<DevicePreferencesResponse>('/v1/preferences', { experience_level: level }).then(requireSettingsOk),
  updateDevicePreferences: (body: {
    uiDensity?: UiDensityValue;
    themeMode?: ThemeModeValue;
    lastLeagueId?: string;
    lastLeagueName?: string;
  }) =>
    authorizedPost<DevicePreferencesResponse>('/v1/preferences', {
      ui_density: body.uiDensity,
      theme_mode: body.themeMode,
      last_league_id: body.lastLeagueId,
      last_league_name: body.lastLeagueName,
    }).then(requireSettingsOk),
  markAlertRead: (leagueId: string, alertKey: string) =>
    authorizedPost<{ ok: boolean; reason: string }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/alerts/read`,
      { alert_key: alertKey },
    ),
  /** Deprecated (GM Stance / Team Situation merge, product decision
   * 2026-09-26) — kept only for a pre-merge build still calling it. Current
   * code reads Team Situation directly via getTeamStance/setTeamStance and
   * derives `strategy` client-side via teamStrategyForStance. */
  getGmStance: (leagueId: string) =>
    authorizedFetch<GmStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-stance`),
  /** Deprecated, see getGmStance above. `null` is a no-op server-side now —
   * Team Situation has no "unset" concept. */
  updateGmStance: (leagueId: string, strategy: TeamStrategy | null) =>
    authorizedPost<GmStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-stance`, { strategy }),
  postTradeAnalyzer: (
    leagueId: string,
    body: {
      sendPlayerIds: string[];
      receivePlayerIds: string[];
      sendPickIds?: string[];
      receivePickIds?: string[];
      strategy?: TeamStrategy;
      lens: ValuationLens;
      partnerRosterId?: string;
    },
  ) =>
    authorizedPost<TradeAnalyzerResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/trade-analyzer`, {
      send_player_ids: body.sendPlayerIds,
      receive_player_ids: body.receivePlayerIds,
      send_pick_ids: body.sendPickIds ?? [],
      receive_pick_ids: body.receivePickIds ?? [],
      strategy: body.strategy ?? 'retool',
      lens: body.lens,
      partner_roster_id: body.partnerRosterId ?? '',
    }),
  // 3-team trade ideas (Pro; Free gets a locked count).
  getMultiTeamTradeIdeas: (leagueId: string, lens: ValuationLens) =>
    authorizedRequest<MultiTeamIdeasResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-ideas/multi?lens=${encodeURIComponent(lens)}`,
    ),
  // 3 to 6 team trade, graded for every team (docs/multi-team-trade-api.md).
  // Not counted against the free weekly limit, so a busy (503) answer is
  // safe to retry even though it is a POST.
  postMultiTeamTradeAnalyzer: (
    leagueId: string,
    body: { transfers: MultiTransfer[]; perspectiveRosterId?: string; lens: ValuationLens },
  ) =>
    authorizedRequest<MultiTeamTradeResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/trade-analyzer/multi`, {
      method: 'POST',
      idempotent: true,
      jsonBody: {
        transfers: body.transfers,
        perspective_roster_id: body.perspectiveRosterId ?? '',
        lens: body.lens,
      },
    }),
  getLeagueDraftPicks: (leagueId: string, options: { lens: ValuationLens }) => {
    const params = new URLSearchParams();
    if (options?.lens) params.set('lens', options.lens);
    const query = params.toString();
    return authorizedFetch<DraftPicksResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/draft-picks${query ? `?${query}` : ''}`,
    );
  },
  getPlayers: async (playerIds: string[]): Promise<Record<string, PlayerSummary>> => {
    const uniqueIds = [...new Set(playerIds.filter(Boolean))];
    if (uniqueIds.length === 0) return {};

    const batches: string[][] = [];
    for (let i = 0; i < uniqueIds.length; i += MAX_PLAYER_IDS_PER_REQUEST) {
      batches.push(uniqueIds.slice(i, i + MAX_PLAYER_IDS_PER_REQUEST));
    }

    const results = await Promise.all(
      batches.map((batch) =>
        authorizedFetch<PlayersResponse>(`/v1/players?ids=${batch.join(',')}`),
      ),
    );

    return results.reduce<Record<string, PlayerSummary>>((acc, result) => {
      Object.assign(acc, result.players);
      return acc;
    }, {});
  },
  // "Report a bad verdict": one fixed reason, no free text; the server stores
  // it anonymously (modules.verdict_feedback). Same body as web's api.postVerdictFeedback.
  postVerdictFeedback: (
    reason: VerdictFeedbackReason,
    context: {
      surface: string;
      platform: string;
      leagueId: string;
      lens: string;
      strategy: string;
      sendIds: string[];
      receiveIds: string[];
      verdictLabel: string;
      confidence: string;
      valueDelta: number | null;
      assumptionsLine: string;
    },
  ) =>
    authorizedPost<{ ok: boolean; reason: string }>('/v1/feedback/verdict', {
      reason,
      surface: context.surface,
      platform: context.platform,
      league_id: context.leagueId,
      lens: context.lens,
      strategy: context.strategy,
      send_ids: context.sendIds,
      receive_ids: context.receiveIds,
      verdict_label: context.verdictLabel,
      confidence: context.confidence,
      value_delta: context.valueDelta,
      assumptions_line: context.assumptionsLine,
    }),
  // "Report a problem": stored as the signed-in user's own feedback row (modules.problem_report). Same body as web's api.postProblemReport.
  postProblemReport: (body: ReturnType<typeof reportBody>) =>
    authorizedPost<{ ok: boolean; reason: string }>('/v1/feedback/report', body),
  recordTradeShare: (
    leagueId: string,
    body: {
      partnerTeamName?: string;
      send: Array<{ name: string; position: string; player_id?: string; value_score?: number | null }>;
      receive: Array<{ name: string; position: string; player_id?: string; value_score?: number | null }>;
      valueEdgeLabel?: string;
      valuationLens?: string;
      source?: 'advice' | 'own';
      confidence?: string;
    },
  ) =>
    authorizedPost<{ ok: boolean; reason: string }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-outcomes`,
      {
        partner_team_name: body.partnerTeamName ?? '',
        send: body.send,
        receive: body.receive,
        value_edge_label: body.valueEdgeLabel ?? '',
        valuation_lens: body.valuationLens ?? '',
        source: body.source ?? 'own',
        confidence: body.confidence ?? '',
      },
    ),
  getPendingTradeOutcomes: () => authorizedFetch<PendingTradeOutcomesResponse>('/v1/trade-outcomes/pending'),
  getCommunityTrades: () =>
    authorizedFetch<CommunityTradesResponse>('/v1/community/trades').then((r) => {
      // "unavailable" = the feed could not be read safely (the opt-out list or the player directory): Try again, never "no trades yet".
      if (r && r.ok === false) throw new ApiError(503, "The feed didn't load. Try again in a moment.", 'community_unavailable');
      return normalizeCommunityTrades(r) as unknown as CommunityTradesResponse;
    }),
  reactToCommunityTrade: (outcomeId: string, emoji: string, action: 'add' | 'remove') =>
    authorizedPost<{ ok: boolean; reason: string }>(`/v1/community/trades/${encodeURIComponent(outcomeId)}/react`, { emoji, action }),
  getSharedCommunityTrades: (limit = 30) =>
    authorizedFetch<SharedCommunityTradesResponse>(`/v1/community/shared-trades?limit=${limit}`).then(normalizeSharedCommunityTrades),
  reactToSharedCommunityTrade: (tradeId: string, emoji: string, action: 'add' | 'remove') =>
    authorizedPost<{ ok: boolean; reason: string }>(`/v1/community/shared-trades/${encodeURIComponent(tradeId)}/react`, { emoji, action }),
  shareCommunityTrade: (body: {
    send: unknown[];
    receive: unknown[];
    grade: string;
    band: string;
    why: string;
    display_name: string;
    /** Default true: posted without a name. */
    anonymous?: boolean;
  }) => authorizedPost<{ ok: boolean; available?: boolean; trade?: SharedCommunityTrade }>('/v1/community/shared-trades', body),
  deleteSharedCommunityTrade: (id: string) =>
    authorizedDelete<{ ok: boolean }>(`/v1/community/shared-trades/${encodeURIComponent(id)}`),
  reportSharedCommunityTrade: (id: string, reason = '') =>
    authorizedPost<{ ok: boolean }>(`/v1/community/shared-trades/${encodeURIComponent(id)}/report`, { reason }),
  getTradeOutcomeHistory: (offset = 0) =>
    authorizedFetch<TradeOutcomeHistoryResponse>(`/v1/trade-outcomes/history${offset > 0 ? `?offset=${offset}` : ''}`),
  // Decision Memory: "Your track record" (basic free, advanced Pro) + decision log write (fails soft server-side).
  getTrackRecord: () => authorizedFetch<TrackRecordResponse>('/v1/decisions/track-record'),
  recordDecision: (body: RecordDecisionBody) =>
    authorizedPost<{ ok: boolean; reason: string }>('/v1/decisions', body),
  answerTradeOutcome: (outcomeId: string, outcome: TradeOutcomeAnswer) =>
    authorizedPost<{ ok: boolean; reason: string }>(
      `/v1/trade-outcomes/${encodeURIComponent(outcomeId)}/answer`,
      { outcome },
    ),
  getMyReferralCode: () => authorizedFetch<ReferralStatusResponse>('/v1/referrals/my-code'),
  /** Credit the inviter for this account (POST /v1/referrals/redeem). `settled` true: the stored code may be forgotten. */
  redeemReferral: (code: string) =>
    authorizedPost<{ ok: boolean; status: string; settled: boolean; message: string }>('/v1/referrals/redeem', { code }),
  getGuessThePlayerLeaderboard: (leagueId: string) =>
    authorizedFetch<GuessThePlayerLeaderboardResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/guess-the-player/leaderboard`,
    ),
  getLiveDraftDiscovery: (leagueId: string) =>
    authorizedFetch<LiveDraftDiscoveryResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/live-draft`),
  getLiveDraftState: (leagueId: string, draftId: string, lens: ValuationLens) =>
    authorizedFetch<LiveDraftStateResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/live-draft/${encodeURIComponent(draftId)}?lens=${encodeURIComponent(lens)}`,
    ),
  getLiveDraftTradeEvaluatorOptions: (leagueId: string, draftId: string) =>
    authorizedFetch<LiveDraftTradeEvaluatorOptionsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/live-draft/${encodeURIComponent(draftId)}/trade-evaluator`,
    ),
  postLiveDraftTradeEvaluator: (
    leagueId: string,
    draftId: string,
    body: {
      sendPickKeys?: string[];
      receivePickKeys?: string[];
      sendPlayerIds?: string[];
      receivePlayerIds?: string[];
      lens: ValuationLens;
    },
  ) =>
    authorizedPost<LiveDraftTradeEvaluatorResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/live-draft/${encodeURIComponent(draftId)}/trade-evaluator`,
      {
        send_pick_keys: body.sendPickKeys ?? [],
        receive_pick_keys: body.receivePickKeys ?? [],
        send_player_ids: body.sendPlayerIds ?? [],
        receive_player_ids: body.receivePlayerIds ?? [],
        lens: body.lens,
      },
    ),
  /** Founder-only product analytics. The server enforces the real
   * app_metadata.founder_ops gate; a non-founder caller gets a 403 ApiError. */
  getFounderAnalytics: (window: string = '7d', signal?: AbortSignal) =>
    authorizedRequest<FounderAnalyticsResponse>(`/v1/founder/analytics?window=${encodeURIComponent(window)}`, signal ? { signal } : undefined),
};
