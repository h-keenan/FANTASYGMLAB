import type { DeskGlance, DeskLive, DeskMoves, GameKeyPlayers } from "./deskTypes";
import { simDeviceTimeZone } from "./deviceTimeZone";
import { createBasketballClient } from "./basketball";
import type { DraftSignalRow } from "./draftSignals";
import type { PlayoffBracket } from "./playoffBracket";
import type { WaiverBoard } from "./waiverBoard";
import { BAD_RESPONSE_MESSAGE, friendlyStatusMessage, isRetryableSessionLookupError, OFFLINE_ERROR_MESSAGE } from "./badDayCopy";
import { normalizeProspectProfile, type ProspectLastSeason, type ProspectProfileResponse } from "./prospectProfile";
import { normalizeCollegeProspects, normalizeLeagueRankings, normalizeMe, normalizeCommissionerIntegrity, normalizeCommunityTrades, normalizeLeagueRosters, normalizeLeagueTeamProfiles, normalizeSharedCommunityTrades } from "./apiDefaults";
import type { SimNotificationsResponse } from "@/lib/simNotifications";
import type { FriendsEnvelope, FriendFindResponse, FriendLinkResponse, FriendSendResponse, FriendSuggestionsResponse, FriendsCountResponse, FriendsPageResponse, InviteSendResponse, InviteSheetResponse } from "./simFriends";
import type { BlocksResponse, PersonCardResponse, SocialChatsResponse } from "./simSocial";
import type { SimLobbyCreateBody, SimLobbyEnvelope, SimLobbyOptions } from "@/lib/simLobby";
import { isRealCode, realEnvelope, type RealEnvelope, type RealOptions } from "@/lib/simReal";
import type { FriendEditResponse, FriendPoolResponse, FriendQueueResponse, FriendSettingsEditBody } from "@/lib/simFriendLeague";
import type { CommissionerResponse, LobbyCommissionerResponse } from "@/lib/simFriendCommissioner";
import type { TradeCentre, TradeResponse } from "@/lib/simFriendTrades";
import type { LeagueCommandResponse, LeagueEnvelope, LeagueFreeAgentsResponse, LeagueHomeResponse, LeagueJoinResponse, LeagueLineupResponse, LeagueListResponse, LeagueOptions } from "./simLeagues";
import type { DraftOptions, DraftPickAnswer, DraftPoll, DraftRoom, DraftEnvelope } from "./simLeagueDraft";
import type { WaiverLog } from "./simFriendWaivers";
import type { ReactionsResponse } from "./simReactions";
import type { BoardScope, LeaderboardResponse, MyRankResponse, ProfileResponse } from "./simLeagueRanks";
import type { CardStylesResponse } from "./simCardStyles";
import type { DailyBoardResponse, DailyTodayResponse, DailyWhich } from "./simDaily";
import type { ChatBlocksResponse, ChatEnvelope, ChatReadResponse, ChatSendResponse, ChatTermsResponse } from "./simChat";
import type { GauntletEnterResponse, GauntletLeaveResponse, GauntletNightResponse, GauntletResultsResponse, GauntletStateResponse } from "./simGauntlet";
import { previewAnswer } from "@/lib/friendLeagues";
import { invitePreviewAnswer, type SimInvitePreview } from "@/lib/simInvite";
import type { AgeCheckEnvelope, FriendEnvelope, FriendOptions, FriendPreview, LearnProgressEnvelope } from "@/lib/friendLeagues";
import { env } from "./env";
import { recordServerOutcome } from "./serverReachability";
import type { TradeCaution } from "./tradeCautions";
import type { VerdictAssumptions, VerdictFeedbackReason, VerdictReportContext } from "@/lib/verdictTrust";
import type { reportBody } from "@/lib/reportProblem";
import { supabase } from "./supabase";
import { simDynastyPaths } from "./simPaths";
import { simBase, simLeagueIdOf, simLeagueTrades, simLeagueWrites } from "./simSource";
import type * as SimGameTypes from "./simGame";
import type { SimForecastResponse } from "./simPresentation";
import type { CandidateCompare, MoveRange } from "./startSitRange";
import { trackClientError } from "./analytics";
import type { PercentileExplorerResponse } from "./percentileExplorer";
import type { OpponentProfileResponse } from "./opponentProfile";
import type {
  CommissionerIntegrityResponse,
  DraftOrderRule,
  DraftOrderRuleResponse,
  VetoCheckRequest,
  VetoCheckResponse,
} from "./commissionerIntegrity";
import { normalizeCommissionerLineups, type CommissionerLineupsResponse } from "./commissionerLineups";
import { FREE_LEAGUE_CAP_MESSAGE, isFreeLeagueLockedBody } from "./freeLeagueCap";
import { isPrivacyMode, maskIfPrivate, unmaskOutgoing } from "./privacy";
import { billingRequest, type BillingFunction } from "./billingClient";
import type { DirectionCheckinAction, DirectionCheckinResponse } from "./directionCheckin";
import type { MultiTeamTradeResponse, MultiTransfer } from "./multiTeamTrade";
import type { MultiTeamIdeasResponse } from "./multiTeamIdeas";
import { isServerBusyError, parseRetryAfterSeconds, withServerBusyRetry } from "./busyRetry";
import { wasHiddenSince } from "./pageHidden";
import { earlyOrFetch, takeEarlyFetch } from "./earlyFetch";
import { usableCheck, type SettingsCheck, type SettingValue } from "./leagueSettingsCheck";
import { clearRequestCache, coalesceRead, hasTabSnapshot, isCacheablePath, isTabPath } from "./requestCache";
import type { UsernameCheck, UsernameMe, UsernameSuggestions } from "@/lib/simUsername";

/**
 * Client for services/mobile_api_service.py. Mirrors mobile/src/lib/api.ts's
 * authorizedRequest pattern: every call re-pulls the current Supabase
 * session (supabase-js's autoRefreshToken keeps it valid) and attaches it
 * as a Bearer header. No session, no request.
 */
const TIMED_OUT = "timed_out";

export class ApiError extends Error {
  status: number;
  /** Stable machine code from the server when present (e.g. "account_required"). */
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
 * with `ok: false`: that is the same failure, so it rejects here and every caller's failure path runs (never a default shown or kept as saved). */
export function requireSettingsOk<T extends { ok?: boolean }>(result: T): T {
  if (result && result.ok === false) throw new ApiError(503, "We couldn't save that. Try again in a moment.", "settings_unavailable");
  return result;
}

const REQUEST_TIMEOUT_MS = 30_000;
/** The sign-in-free reads (an invite preview) give up after this long. */
const PUBLIC_READ_TIMEOUT_MS = 8_000;

/** Failed-API-call telemetry: only server faults (5xx) and transport failures
 * (status 0); expected 4xx are normal control flow. Reports the page route +
 * status class only, never the API path or ids. */
function reportApiFailure(status: number): void {
  if (status !== 0 && status < 500) return;
  try {
    trackClientError("provider_error", null, { status });
  } catch {
    // telemetry must never change request behavior
  }
}

async function performRequest<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; jsonBody?: unknown; signal?: AbortSignal; idempotent?: boolean } | undefined,
  accessToken: string,
  userId?: string,
): Promise<T> {
  // Server load shedding (503 server_busy + Retry-After): idempotent reads
  // wait the hinted time and retry a couple of times before surfacing.
  let startedAt = Date.now();
  const once = () => {
    startedAt = Date.now();
    return performRequestOnce<T>(path, init, accessToken, userId);
  };
  try {
    return await withServerBusyRetry(once, {
      canRetry: (init?.method ?? "GET") === "GET" || init?.idempotent === true,
      signal: init?.signal,
      // No answer at all. A time-out counts only when the page was in the background meanwhile: the phone had paused it.
      isDropped: (error) => error instanceof ApiError && error.status === 0 && (error.code !== TIMED_OUT || wasHiddenSince(startedAt)),
    });
  } catch (error) {
    // Busy responses are not reported per attempt (see performRequestOnce);
    // report once, when the busy state outlasted the retries.
    if (isServerBusyError(error)) reportApiFailure(503);
    throw error;
  }
}

async function performRequestOnce<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; jsonBody?: unknown; signal?: AbortSignal; idempotent?: boolean } | undefined,
  accessToken: string,
  userId?: string,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  // A caller-supplied signal (e.g. the user left the page) cancels this request too.
  if (init?.signal) {
    if (init.signal.aborted) controller.abort();
    else init.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }

  let response: Response;
  try {
    const url = `${env.apiBaseUrl}${path}`;
    // The Today first-paint request may already be in flight (the inline early-fetch script, lib/earlyFetch.ts): reuse it
    // when it is for this exact URL, user and league, otherwise (or if it failed) send our own. Plain GETs only.
    const early = (init?.method ?? "GET") === "GET" && init?.jsonBody === undefined ? takeEarlyFetch(url, userId) : null;
    response = await earlyOrFetch(early, controller.signal, () =>
      fetch(url, {
        method: init?.method ?? "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(init?.jsonBody !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        // Privacy mode is display-only: masked labels never go back to the server.
        ...(init?.jsonBody !== undefined ? { body: JSON.stringify(unmaskOutgoing(init.jsonBody)) } : {}),
        signal: controller.signal,
      }),
    );
    recordServerOutcome(true);
  } catch (error) {
    reportApiFailure(0);
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(0, "The request timed out. Check your connection and try again.", TIMED_OUT);
    }
    recordServerOutcome(false);
    throw new ApiError(0, OFFLINE_ERROR_MESSAGE);
  } finally {
    clearTimeout(timeoutId);
  }

  let body: unknown = null;
  let bodyUnreadable = false;
  try {
    body = await response.json();
  } catch {
    body = null;
    bodyUnreadable = response.status !== 204 && response.headers.get("Content-Length") !== "0";
  }

  if (!response.ok) {
    // The API writes `error` (FastAPI's own shape is `detail`): read both so a specific server message is not dropped.
    const fields = body && typeof body === "object" ? (body as { detail?: unknown; error?: unknown; code?: unknown; reason?: unknown }) : {};
    const detailField = fields.detail ?? fields.error;
    const detail = typeof detailField === "string" ? detailField : "";
    const codeField = fields.code ?? fields.reason;
    const code = typeof codeField === "string" ? codeField : undefined;
    const retryAfter = parseRetryAfterSeconds(response.headers.get("Retry-After"));
    const apiError = new ApiError(response.status, friendlyStatusMessage(response.status, detail), code, retryAfter);
    if (!isServerBusyError(apiError)) reportApiFailure(response.status);
    throw apiError;
  }

  // A 2xx that is not JSON is a proxy or error page (HTML), not data: a null body would crash the screen downstream.
  if (bodyUnreadable) {
    reportApiFailure(502);
    throw new ApiError(502, BAD_RESPONSE_MESSAGE, "bad_response");
  }

  if (isFreeLeagueLockedBody(body)) {
    throw new ApiError(200, FREE_LEAGUE_CAP_MESSAGE);
  }

  return maskIfPrivate(body) as T;
}

/**
 * The current access token. A session lookup that failed because the device is offline or the auth service is down is NOT a
 * signed-out session (auth-js keeps the stored session and retries): say so, so the user gets "check your connection" and a retry
 * instead of "session ended" with a button that signs them out.
 */
async function requireAccessToken(): Promise<{ accessToken: string; userId?: string }> {
  const { data, error } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    if (error && isRetryableSessionLookupError(error)) throw new ApiError(0, OFFLINE_ERROR_MESSAGE);
    throw new ApiError(401, "Not signed in.");
  }
  return { accessToken, userId: data.session?.user?.id };
}

async function authorizedRequest<T>(
  path: string,
  init?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; jsonBody?: unknown; signal?: AbortSignal; idempotent?: boolean; fresh?: boolean },
): Promise<T> {
  const { accessToken, userId } = await requireAccessToken();
  const method = init?.method ?? "GET";
  if (method !== "GET") {
    // A write may change what any read returns: never serve a reused read after one.
    clearRequestCache();
    try {
      return await performRequest<T>(path, init, accessToken, userId);
    } finally {
      // A read that started while the write was still running saw the game mid-change (Start season: the lineup read
      // saw the draft): drop whatever it left behind now that the write is done.
      clearRequestCache();
    }
  }
  const signal = init?.signal;
  // Only a read nobody else shares (a search, a poll) is really cancelled. A tab or reference read is held for other pages, so a
  // caller that leaves only lets go of it: cancelling it would throw away the copy the next tab opens from.
  if (signal && !isTabPath(path) && !isCacheablePath(path)) return performRequest<T>(path, init, accessToken, userId);
  // Same user + same privacy view + same path: one request, however many callers (see requestCache.ts).
  const shared = coalesceRead<T>(
    `${accessToken}|${isPrivacyMode() ? "p" : "-"}|${path}`,
    isCacheablePath(path),
    () => performRequest<T>(path, signal ? { ...init, signal: undefined } : init, accessToken, userId),
    Date.now,
    { enabled: isTabPath(path), fresh: init?.fresh },
  );
  return signal ? letGoOnAbort(shared, signal) : shared;
}

/** The shared read goes on; this caller's promise rejects like a cancelled fetch as soon as its signal aborts. */
function letGoOnAbort<T>(shared: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    shared.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Free agents the Waivers read asks for (the app asks for the same 300); a typed search reaches deeper on the server. */
export const WAIVERS_PAGE_LIMIT = 300;

export type LeagueTab = "dashboard" | "my-team" | "matchup" | "waivers";

/** The exact request paths the four tab pages issue (same strings as their api getters, so the cache keys match). */
function leagueTabPath(leagueId: string, lens: string, tab: LeagueTab): string {
  const base = `/v1/leagues/${encodeURIComponent(leagueId)}/${tab}?lens=${encodeURIComponent(lens)}`;
  return tab === "waivers" ? `${base}&limit=${WAIVERS_PAGE_LIMIT}` : base;
}

/**
 * Warms the sibling tabs' reads (one at a time, skipping any already held) so moving to them paints from memory.
 * Best effort: a failed warm is ignored and the page fetches normally.
 */
export async function prefetchLeagueTabs(leagueId: string, lens: string, current: LeagueTab, isCancelled: () => boolean): Promise<void> {
  const tabs: LeagueTab[] = ["dashboard", "my-team", "matchup", "waivers"];
  for (const tab of tabs) {
    if (tab === current || isCancelled()) continue;
    try {
      const { accessToken } = await requireAccessToken();
      const path = leagueTabPath(leagueId, lens, tab);
      if (hasTabSnapshot(`${accessToken}|${isPrivacyMode() ? "p" : "-"}|${path}`)) continue;
      await authorizedRequest<unknown>(path);
    } catch {
      /* best effort */
    }
  }
}

/** Stripe web-billing call (plans / checkout / portal): same session lookup as
 * authorizedRequest, but routed through lib/billingClient.ts. */
async function authorizedBillingRequest<T>(
  name: BillingFunction,
  init?: { method?: "GET" | "POST"; jsonBody?: unknown },
): Promise<T> {
  const { accessToken } = await requireAccessToken();
  return billingRequest<T>(name, accessToken, init);
}

/** Authenticated binary GET (e.g. a share-card PNG) — mirrors
 * authorizedRequest/performRequest's auth, timeout, and error-detail
 * handling, but returns a Blob instead of parsing JSON (a PNG body isn't
 * JSON, and parsing it as such would always throw). `baseUrl` is the API
 * by default; "" targets this web app's own origin (the share-card
 * routes). */
async function authorizedBinaryRequest(
  path: string,
  baseUrl: string = env.apiBaseUrl,
  jsonBody?: unknown,
): Promise<Blob> {
  const { accessToken } = await requireAccessToken();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: jsonBody === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(jsonBody === undefined ? {} : { "Content-Type": "application/json" }),
        // Share cards are drawn server-side from upstream data; tell that
        // route to mask names/avatars the same way the app does.
        ...(baseUrl === "" && isPrivacyMode() ? { "X-Privacy-Mode": "1" } : {}),
      },
      body: jsonBody === undefined ? undefined : JSON.stringify(unmaskOutgoing(jsonBody)),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(0, "The request timed out. Check your connection and try again.");
    }
    throw new ApiError(0, OFFLINE_ERROR_MESSAGE);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body: unknown = await response.json();
      detail =
        body && typeof body === "object" && "detail" in body
          ? String((body as { detail?: unknown }).detail ?? "")
          : "";
    } catch {
      detail = "";
    }
    throw new ApiError(response.status, friendlyStatusMessage(response.status, detail));
  }

  return response.blob();
}

export interface MeResponse {
  ok: boolean;
  user: {
    id: string;
    email: string;
    entitlement: "free" | "premium";
    sleeper_username: string;
    profile_status: string;
    /** Where a paid plan is billed ("stripe" | "store" | "none" | "unknown"); see lib/billingSource.ts. */
    billing_source?: string;
    league_cap: number;
    /** ISO end of an in-progress free trial, "" when not trialing. */
    trial_ends_at?: string;
  };
  premium_benefits: string[];
  /** Free-vs-Pro rows from the enforced limits; see lib/premiumComparison.ts. */
  premium_comparison?: { key: string; label: string; free: string; pro: string }[];
}

export interface BillingPlan {
  tier: "pro" | "front_office";
  interval: "monthly" | "annual";
  label: string;
  price: string;
  cadence: string;
  features: string[];
}

/** Free-trial offer for the signed-in account. `eligible` is false when the
 * trial is disabled or the account already had one (one trial per account). */
export interface BillingTrial {
  days: number;
  eligible: boolean;
}

export interface BillingPlansResponse {
  ok: boolean;
  plans: BillingPlan[];
  trial?: BillingTrial;
  /** Zach, 2026-10-19 ("we dont need renders publuishable" / "find a work
   * around" — web-next isn't deployed on Render, so there's no
   * NEXT_PUBLIC_ build-time pipeline to bake this into): served at
   * runtime from here instead, before the user can even reach Subscribe.
   * Intentionally public/safe to ship to the client. */
  stripe_publishable_key: string;
}

export interface BillingCheckoutResponse {
  ok: boolean;
  /** Present for the "hosted" ui_mode (the default) — redirect the browser here. */
  checkout_url?: string;
  /** Present for ui_mode="embedded" — mount via Stripe.js's EmbeddedCheckout instead. */
  client_secret?: string;
}

export interface BillingPortalResponse {
  ok: boolean;
  portal_url: string;
}

export interface SleeperLeagueSummary {
  league_id: string;
  name: string;
  season: string;
  total_rosters: number;
  /** Sleeper's league avatar thumbnail; empty when the league has none. */
  avatar_url?: string;
}

export interface SleeperLeaguesResponse {
  ok: boolean;
  status: string;
  username: string;
  leagues: SleeperLeagueSummary[];
  message: string;
  /** True when one season's lookup failed: the list may be missing leagues (say so, offer retry). */
  partial?: boolean;
  partial_message?: string;
  /** Present only when a pending ?ref= code was sent with the lookup. `pending_verification`: guest or
   * unverified account, nothing was credited, keep the code for later. */
}

export interface SaveLeagueResponse {
  ok: boolean;
  reason: string;
  cap: number;
  /** True when the server started warming this league's first-load data;
   * poll getLeagueWarmupStatus for real progress. */
  warming?: boolean;
  league?: { league_id: string; league_name: string; is_default: boolean; platform?: "sleeper" | "espn" | "fleaflicker" | "mfl" | "yahoo" };
}

/** GET /v1/leagues/{id}/warmup-status: "none" means nothing to wait for. */
export interface LeagueWarmupStatus {
  ok: boolean;
  state: "none" | "running" | "done" | "error";
  stages: { roster: boolean; values: boolean; trades: boolean };
}

/** POST /v1/espn/leagues/preview (modules/espn_leagues.py). Public ESPN
 * leagues only; `league.league_key` is the id POST /v1/leagues/save takes. */
export interface EspnLeagueTeam {
  roster_id: string;
  team_name: string;
  owner_name: string;
  player_count: number;
  matched_player_count: number;
}

export interface EspnFeatureSupport {
  feature: string;
  status: "available" | "not_available";
  note: string;
}

export interface EspnLeaguePreviewResponse {
  ok: boolean;
  reason: string;
  message: string;
  /** reason "private_league" only: true when the server can store an ESPN login (see EspnCredentialsResponse). */
  can_connect?: boolean;
  /** Fleaflicker / MFL previews (POST /v1/import/preview) only. */
  platform?: "fleaflicker" | "mfl" | "yahoo";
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
    unmatched_examples?: Array<{ name: string; position: string; team: string }>;
    /** Players that couldn't be matched to a FantasyDesk player; left off the roster. */
    unmapped_players?: Array<{ name: string; position: string; team: string; fantasy_team: string; reason: string }>;
  };
  features?: EspnFeatureSupport[];
  /** Questions the platform could not answer (lib/leagueSettingsCheck.ts). Absent on an older server. */
  settings_check?: SettingsCheck;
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
  /** Our league key ("yahoo:461.l.12345:2026"); what the preview and save take. */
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
  /** "reconnect_needed" | "not_connected" | "yahoo_unavailable" | ... */
  reason?: string;
  message?: string;
}

export interface YahooOAuthStartResponse {
  ok: boolean;
  authorize_url?: string;
  reason?: string;
  message?: string;
}

export interface MyRosterResponse {
  ok: boolean;
  roster: Record<string, unknown> | null;
  reason: string;
}

export interface BriefingMentionedPlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  player_tier: string;
  injury_status?: string;
}

export interface BriefingItem {
  category: string;
  headline: string;
  reason: string;
  supporting_context: string | null;
  destination: string;
  route_player_id: string;
  route_player_name: string;
  route_player_position: string;
  route_player_team: string;
  route_player_tier: string;
  route_player_score: number | null;
  route_player_injury_status: string;
  // Every player the card's text actually names (e.g. Injury Alert's "3
  // injured starters") — not just the single route_player_* above. Empty
  // for every single-player tile.
  mentioned_players: BriefingMentionedPlayer[];
  recommendation_narrative: string | null;
  // Today's Game Plan's "Top Trade Opportunity" tile (modules.dashboard_
  // engine.build_trade_tile) nests the real give/get package here rather
  // than in the single route_player_* fields above — GamePlanCard reads
  // trade_package to render the same ExchangeSide give/get cards Trade Hub
  // uses, not a generic avatar row.
  presentation: ({ trade_package?: TradePackage } & Partial<Pick<TradeIdea, "posture" | "posture_label" | "posture_note" | "posture_alignment">> & Record<string, unknown>) | null;
  recommendation_id: string;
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
  key_injuries_summary: string;
  top_injury_impact_summary: string;
  top_injury_impact_players: InjuryImpactPlayer[];
  injured_starters: number | null;
  average_age: number | null;
  power_rank: number | null;
  power_rank_tied: boolean;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  starter_rank: number | null;
  starter_rank_tied: boolean;
  bench_rank: number | null;
  bench_rank_tied: boolean;
}

/** One row of the Dashboard's "This week" strip (modules/this_week.py). */
export interface ThisWeekRow {
  key: "lineup" | "waiver" | "trade";
  status: string;
  tone: "positive" | "risk" | "waiver" | "trade" | "neutral";
  headline: string;
  why: string;
  cta_label: string | null;
  route: "matchup" | "waivers" | "trade_hub" | null;
  player_id: string;
}

export interface ThisWeek {
  mode: "in_season" | "next_action";
  week: number | null;
  rows: ThisWeekRow[];
  /** The league's waiver day (Sleeper numbering, Monday = 0). Additive; absent on older servers or for daily waivers, clients then assume Tue/Wed. */
  waiver_day_of_week?: number | null;
  next_action: {
    headline: string;
    why: string;
    cta_label: string;
    route: "draft_center" | "live_draft" | "trade_hub" | "connect_league";
  } | null;
}

export interface DashboardResponse {
  ok: boolean;
  /** ISO time of the oldest last-known provider payload served because a refresh failed (429 / timeout / outage). Absent on live data. */
  sleeper_data_as_of?: string;
  /** Additive; absent on older servers, null when there is nothing real to show. */
  this_week?: ThisWeek | null;
  /** Sleeper's league status, sent only with an empty roster so the page can tell a draft still running from a team with no players. */
  league_status?: string;
  items: BriefingItem[];
  quiet: boolean;
  quiet_reason: string;
  team_snapshot: TeamSnapshot | null;
  reason: string;
  entitlement: {
    is_premium: boolean;
    visible_count: number;
    hidden_count: number;
    /** The server's Free cap on next moves (FREE_DASHBOARD_VISIBLE_ITEMS). */
    free_limit?: number;
  };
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

/** GET /v1/guess-the-player's `prompt` — the hidden-identity payload for
 * today's featured player/week. The real player's name/team are never
 * present directly here, only buried (indistinguishably from the
 * distractors) inside `options` — see services/mobile_api_service.py's
 * _guess_the_player_public_prompt. `stat_line` holds only real per-week
 * fields this app actually tracks (targets/receptions/rush or pass
 * attempts) — never a fabricated yards/TD figure, since the backend's
 * weekly stats cache doesn't retain those at weekly granularity (see
 * modules/guess_the_player.py's module docstring). */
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
   * resolvePlayerTier already normalize everywhere else, so the prestige
   * ring can render even before the reveal. */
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
  last_result: "correct" | "incorrect" | null;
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

/* "Who is who?" name-match mode — a SECOND, distinct daily mini-game
 * (coridian_, 2026-10-19, same Discord thread as Guess the Player above):
 * "you get two players and one player is, you know, a known name that's
 * good, and then one player is kind of an unknown name who maybe has
 * better stats than the known name, and so you pick and choose who is
 * who." Unlike Guess the Player, BOTH players' real identity is shown up
 * front — what's hidden is which of the two real, unlabeled stat lines
 * ("Slot A"/"Slot B") belongs to which player. Mirrors
 * services/mobile_api_service.py's _guess_the_player_name_match_*
 * helpers. Its own daily pick and its own persisted streak — never mixed
 * with GuessThePlayerStreak above. */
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
  last_result: "correct" | "incorrect" | null;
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

/** League-scoped leaderboard for both Guess the Player mini-games' real,
 * persisted streaks — mirrors services/mobile_api_service.py's GET
 * .../guess-the-player/leaderboard and modules.guess_the_player_leaderboard's
 * build_leaderboard output. `member_id` is an opaque per-league id, never
 * the raw Supabase auth user_id (see that module's docstring); it exists
 * purely as a stable React key. "Leaguemates" here means the other
 * FantasyDesk accounts that have this same league saved — not every real
 * Sleeper manager in the league, most of whom have no app account at all. */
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
  /** False only when the backend's service-role Supabase access isn't
   * configured — distinct from "configured but nobody else has an
   * account here yet" (also an empty `entries` array, but `configured`
   * stays true). */
  configured: boolean;
  stat_line: { entries: GuessThePlayerLeaderboardEntry[] };
  name_match: { entries: GuessThePlayerLeaderboardEntry[] };
}

/** One roster slot on My Team's Roster Core/Depth — mirrors mobile's
 * LineupPlayer (mobile/src/lib/api.ts), the reference implementation for
 * GET .../my-team. `overall_rating` is the 0-99 "OVR" badge, percentiled
 * against the full league-eligible pool at this position (see that
 * endpoint's docstring) — null when that position's pool was too thin to
 * rank against, in which case the circular gauge must not render at all,
 * never a fabricated value. */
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
  injury_label: string;
  ruled_out: boolean;
  tier: string | null;
  score: number | null;
  slot: string | null;
  suggested_starter: boolean;
  roster_slot?: "starter" | "bench" | "ir" | "taxi";
  opportunity_label: string | null;
  /** League-wide rank at his position (canonical, value based); null/absent when the pool has no rank for him. */
  /** Season points per game from the same player pool; absent/null with no games played. */
  ppg?: number | null;
  /** PPR points in the last completed week; null/absent on bye, not played, or week 1. */
  last_week_points?: number | null;
  position_rank?: number | null;
  overall_rating: number | null;
  /** In-season weekly lineup gate: "Bye" / "Out" / "IR" / "PUP" /
   * "Suspended" when this player can't start this week, else null. Absent
   * from older API builds. */
  start_ineligible_reason?: string | null;
  on_bye?: boolean;
  /** His own NFL game has kicked off: locked, cannot be swapped (lib/lineupLock.ts). */
  game_locked?: boolean;
  /** Server verdicts from modules/lineup_lock.py: a fixable Out/bye starter, vs hurt after kickoff (info only). */
  lineup_issue?: boolean;
  left_game?: boolean;
  /** The points figure this week's lineup ranked him on, and its source. */
  lineup_points?: number | null;
  lineup_points_basis?: "projection" | "value_estimate" | "value" | null;
}

export type LineupBasis = "season_value" | "weekly_projection" | "weekly_availability";

/** League trade-window state from Sleeper's settings.trade_deadline
 * (services: modules.league_calendar.trade_window). Additive — absent on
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
  cost_source: "keeper_pick" | "last_draft_round" | null;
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
  keep_count_basis?: "league_setting" | "previous_draft" | "declared_keepers" | "unknown";
  unpriced_count?: number;
  /** Rounds added to each keeper's cost (user-set per league, 0-3). */
  round_penalty?: number;
}

export interface MyTeamResponse {
  ok: boolean;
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
  /** Starting slots left open because no eligible player could fill them
   * this week (everyone at that spot is on bye or ruled out). */
  open_slots?: string[];

  /** Sleeper settings.best_ball — Sleeper sets the lineup itself, so the
   * suggested starters/bench split is hidden in favor of one roster list. */
  best_ball?: boolean;
  lineup_advice_message?: string;
  trade_window?: TradeWindow;
}

/** One position room's need classification — GET .../my-team-needs'
 * `position_groups`, straight off modules.trade_analyzer_fit.
 * build_team_needs_assessment (see that endpoint's docstring). */
export interface PositionNeedGroup {
  position: string;
  classification: "covered" | "short_term_need" | "future_risk" | string;
  reasons: string[];
  upgrade_opportunity: boolean;
  temporary_injury_pressure: boolean;
}

export interface BiggestNeed {
  label: string;
  value: string;
  note: string;
  /** "offseason" when a rebuilding team has few weeks left and the headline looks ahead. Absent on older servers. */
  framing?: "current" | "offseason";
}

export interface MyTeamNeedsResponse {
  ok: boolean;
  reason: string;
  show_franchise_construction: boolean;
  superflex: boolean;
  te_premium: boolean;
  /** League-relative position rooms (QB/RB/WR/TE) — My Team's Strength &
   * Pressure "Strength" card. */
  strengths: string[];
  /** Short-term-need rooms not already explained by a temporary injury —
   * the same "Pressure point" card. */
  weaknesses: string[];
  biggest_need: BiggestNeed | null;
  position_groups: PositionNeedGroup[];
  /** The numbers behind each room (slot ranks, depth, aging, future gap); null when the model had no result. Absent on older servers. */
  needs_model?: NeedsModel | null;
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
  // Already-computed Standings-board presentation fields (modules.
  // league_standings.build_league_standings_bundle, via GET
  // .../team-rankings) — null until standings_available (see
  // LeagueTeamRankingsResponse.standings_available below).
  standing_rank: number | null;
  win_pct_label: string | null;
  points_for_label: string | null;
  points_against_label: string | null;
  playoff_status: string | null;
  on_playoff_line: boolean;
  power_rank: number | null;
  power_rank_tied: boolean;
  power_score: number | null;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  franchise_score: number | null;
  draft_capital_rank: number | null;
  draft_capital_rank_tied: boolean;
  draft_capital_score: number | null;
  pick_count: number | null;
  first_rounders: number | null;
  starter_rank: number | null;
  starter_rank_tied: boolean;
  starter_score: number | null;
  bench_rank: number | null;
  bench_rank_tied: boolean;
  bench_score: number | null;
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
  trade_tendency: string;
  trade_tendency_buy_count?: number;
  trade_tendency_sell_count?: number;
  transaction_activity_count: number;
  firsts_acquired: number;
  firsts_sent: number;
  current_streak: number;
  team_badges: string[];
  injured_starters: number | null;
  /** Real, server-computed injury-impact label ("Stable" when nothing is
   * meaningfully affecting this roster) — modules.league_rankings.
   * build_roster_health_metrics_frame, the same source My Team's Team
   * Snapshot and Dashboard's Team Snapshot tile read. */
  health_flag: string | null;
}

export interface LeagueTeamRankingsResponse {
  ok: boolean;
  teams: TeamRanking[];
  reason: string;
  standings_available: boolean;
  standings_message: string;
  season: string;
  week_label: string;
  playoff_teams: number | null;
}

/** Real Monte-Carlo rest-of-season simulation result for one team —
 * mirrors mobile's PlayoffOddsTeam (mobile/src/lib/api.ts), the reference
 * client for GET .../playoff-odds. `clinched`/`eliminated` are only ever
 * true at exactly 100/0 — a structural property of the simulation. */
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
  ok: boolean;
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
  upsell: PremiumUpsell | null;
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
  upsell: PremiumUpsell | null;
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
  status: "ok" | "insufficient_history" | "unavailable";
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
  signal: "buy_low" | "sell_high";
  factors: ValueSignalFactor[];
}

export interface ValueSignalsResponse {
  ok: boolean;
  /** history_building = fewer than min_span_days of snapshots; lists are empty. */
  status: "ok" | "history_building" | "unavailable";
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
  upsell: PremiumUpsell | null;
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

/** One give/get asset inside a trade idea's package — mirrors mobile's
 * PresentationAsset (mobile/src/lib/api.ts), the same
 * modules.compact_fantasy_assets.presentation_asset shape GET .../trade-hub
 * already serializes. Only the fields the Trade Hub card actually renders
 * are declared here; the picker/valuation-detail fields mobile's
 * PickDetailScreen reads are left off since web-next has no pick-detail
 * screen yet. */
export interface TradeAsset {
  asset_type: "player" | "pick";
  player_id?: string;
  name?: string;
  position?: string;
  team?: string;
  age?: number | null;
  score?: number | null;
  role?: string;
  injury_status?: string;
  tier?: string;
  overall_rating?: number | null;
  label?: string;
  season?: string;
  round?: string;
  pick_no?: number;
  projected_range?: string;
  owner_team_name?: string;
  original_team_name?: string;
  /** Projected draft slot from the ORIGINAL owner's projected finish, e.g. "1.04". */
  projected_slot_label?: string | null;
  projected_slot_number?: number | null;
}

export interface TradePackage {
  send: TradeAsset[];
  receive: TradeAsset[];
  value_edge: string;
  confidence: string;
}

/** One trade-idea card — mirrors mobile's TradeIdea (mobile/src/lib/api.ts),
 * the same modules.trade_hub_engine.TradeIdeaCard.to_dict() shape
 * GET .../trade-hub returns for both mobile and web. `send_score`/
 * `receive_score` are the real, untruncated per-side totals (added in
 * Revision 3 for this page's lean bar — see that endpoint's docstring). */
export interface TradeIdea {
  /** Short neutral line on why the idea fits (or not) the partner: need, posture, age. */
  partner_fit_reason?: string;
  /** Set when the idea would overfill the roster; its numbers already include the cuts. */
  roster_overflow?: RosterOverflow | null;
  partner_team_name: string;
  /** Set when the partner is matched to exactly one roster; opens the team sheet. */
  partner_roster_id?: string | null;
  partner_team_avatar_url?: string | null;
  partner_team_archetype_label?: string;
  partner_trade_tendency?: string;
  rationale: string;
  trade_gain: number;
  confidence_label: string;
  market_realism_label: string;
  reasoning_tags: string[];
  package: TradePackage;
  category: string;
  value_edge_band: string;
  impact_tag: string;
  landed_gm_target_player_ids: string[];
  send_score: number;
  receive_score: number;
  /** Stable identity for this exact idea (modules.trade_hub_ui.
   * idea_recommendation_id) — optional only for older test fixtures that
   * pre-date it; a real GET .../trade-hub response always sends one.
   * ShareTradeButton uses it to ask GET .../trade-hub/{id}/share-card.png
   * for a branded PNG of precisely this idea. */
  recommendation_id?: string;
  /** Team posture the idea was graded and ranked under (modules/trade_posture.py);
   * the same one the Trade Analyzer uses. Additive: absent on older servers. */
  posture?: TradePosture | null;
  /** Honest Analyzer label when the idea is a trade-off ("GOOD VALUE, COSTS YOUR LINEUP"). */
  posture_label?: string;
  /** One sentence naming the posture and the trade-off, when it changes the story. */
  posture_note?: string;
  /** Whether the idea fits the posture: aligned (e.g. adds lineup points for a contender), neutral, or costly. */
  posture_alignment?: "aligned" | "neutral" | "costly" | "";
  /** Expected lineup points the idea moves over the remaining weeks. */
  lineup_points?: number | null;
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
  verdict: "hold";
  reason: string;
  headline: string;
  why: { factor: string; text: string }[];
  /** True when ideas below are still worth a look, but optional. */
  ideas_optional: boolean;
}

/** Mobile twin: mobile/src/lib/api.ts AllTradesEntitlement / AllTradesResponse (GET .../all-trades, ideas across every roster). */
export interface AllTradesEntitlement {
  is_premium: boolean;
  free_limit: number;
  ad_bonus_per_unlock: number;
  max_ad_unlocks: number;
  ad_unlocks_applied: number;
  /** Free-only ideas remaining after this page, carried forward via shownCount on the next "Load more". */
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

export interface TradeHubResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  ok: boolean;
  ideas: TradeIdea[];
  reason: string;
  entitlement: TradeHubEntitlement | null;
  /** The effective team strategy (contender/rebuild/retool/...) these
   * ideas were generated under — Trade Hub applies a strategy-driven
   * age-curve adjustment to player value that Waivers/Dashboard/PQV's
   * plain valuation pipeline doesn't, so the same player can show a
   * different number here. Logic audit, 2026-10-18. */
  team_strategy: string;
  /** reason === "trade_deadline_passed" carries this user-facing copy. */
  message?: string;
  /** Honest "make no trade" answer; null when trading is the better move. */
  hold?: TradeHubHold | null;
  /** Plain-English line for the effective strategy. */
  posture_sentence?: string;
  /** The resolved team posture these ideas were graded and ranked under. */
  posture?: TradePosture | null;
  trade_window?: TradeWindow;
}

/** One built offer from GET .../trade-target (modules.trade_target_offers). */
export interface TradeTargetOffer {
  rank: number;
  title: string;
  send: Array<{ kind: "player" | "pick"; id: string; label: string; position: string; value: number }>;
  receive: Array<{ kind: "player" | "pick"; id: string; label: string; position: string; value: number }>;
  /** Same display shape as every trade card (ExchangeSide rows). */
  package: TradePackage;
  send_value: number;
  receive_value: number;
  verdict: string;
  value_delta: number | null;
  lineup_points: number | null;
  posture_label: string;
  acceptance: { label: "Likely" | "Possible" | "Long shot"; reason: string };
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

/** GET .../trade-finder's response — the same TradeIdea card shape as
 * Trade Hub (both serialize through modules.trade_hub_engine's shared card
 * projection), restricted to whatever player_ids the caller selected.
 * Deliberately a narrower type than TradeHubResponse rather than reusing it:
 * this endpoint never returns an `entitlement` key at all (see that
 * endpoint's own docstring — Trade Finder isn't free-tier-limited the way
 * Trade Hub's board is), so typing it as TradeHubResponse the way mobile's
 * api.ts does would claim a field that's never actually on the wire. */
/** Why a Trade Finder "closest option" is NOT a realistic trade yet, and
 * what would change it (modules.trade_ideas.finder_closest_note). */
export interface TradeFinderNote {
  stage: string;
  /** "Stretch", "Overpay", "We added" or "Without <asset>": never blank, and a
   * near miss is never presented as realistic. */
  label: string;
  reason: string;
  value_gap?: number;
  /** Selected assets a "Without ..." alternative leaves out. */
  missing?: string[];
  /** Picks WE added to a result ("We added"). */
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

/** GET .../trade-finder `search`: where the search ended up and, when it
 * found nothing realistic, the measured reasons (modules.trade_ideas.
 * finder_search_payload). `error` means the search crashed, which is not the
 * same as "no trades exist". */
export interface TradeFinderSearch {
  status: "found" | "closest" | "none" | "error" | "selected_assets_blocked";
  found: number;
  closest: number;
  /** Plain-English summary, never blank. */
  headline?: string;
  /** Typed reason, "selected_assets_blocked: <asset> because <reason>". */
  reason?: string;
  blocked?: TradeFinderBlockedAsset[];
  overpay?: number;
  selection?: { labels: string[]; value: number };
  reasons?: TradeFinderSearchReason[];
  partners_checked?: number;
}

export type TradeFinderClosestIdea = TradeIdea & { finder_note?: TradeFinderNote };

export interface TradeFinderResponse {
  ok: boolean;
  /** Every package includes ALL selected assets. A package carrying a pick we
   * added has `finder_note.label === "We added"`. */
  ideas: TradeFinderClosestIdea[];
  /** Labelled stretches (overpay), near misses and "Without X" alternatives.
   * Older servers omit it. */
  closest?: TradeFinderClosestIdea[];
  search?: TradeFinderSearch;
  reason: string;
  /** Trade Finder is Premium-only (matches app.py's current_user_is_premium()
   * gate) — a Free caller gets an empty idea list plus `upsell` instead of
   * real search results. */
  is_premium: boolean;
  upsell: PremiumUpsell | null;
  message?: string;
  trade_window?: TradeWindow;
  posture?: TradePosture | null;
}

// player_id/name/position/team/age/status/injury_status/tier/score mirror
// RankedPlayer, but position_rank/overall_rank here are wire-relative (rank
// among available free agents), not the league-global canonical_* rank
// /rankings returns — deliberately separate, matching
// services/mobile_api_service.py's get_league_waivers and mobile's own
// WaiverPlayer (mobile/src/lib/api.ts), the reference implementation for
// this endpoint.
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
  acquisition?: "free_agent_now" | "on_waivers" | "locked_until_waivers" | "unknown" | null;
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
  // Sleeper's GLOBAL trending-add signal — cross-league, last-24h add
  // velocity across every league on Sleeper, NOT scoped to this league. See
  // modules.waivers_ui.annotate_sleeper_trending_add.
  sleeper_trending_add: boolean;
  sleeper_trending_add_count: number | null;
  sleeper_trending_add_rank: number | null;
  // This week's real NFL opponent (context only — never factored into
  // score/position_rank/overall_rank). Null in the offseason/draft.
  opponent: string | null;
  opponent_is_home: boolean | null;
  opponent_defense_tier: "tough" | "average" | "weak" | null;
  /** 0-99 "OVR" badge, percentiled against the full league-eligible pool at
   * this position (rostered players included) — same curve/gate as
   * MyTeamResponse's LineupPlayer.overall_rating; null when that position's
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
   * same already-computed signals that ranked it into Priority Adds. */
  confidence_label: string;
  confidence_reason: string;
  /** One plain line from modules.waivers_logic.waiver_recommendation weighing need, upgrade size, age/upside, competition and posture; same text as confidence_reason when a badge shows. */
  recommendation_reason?: string;
  /** Names the player of yours this add backs up (handcuff) or covers for (injured starter); "" when neither. */
  handcuff_of?: string;
  injury_cover_for?: string;
  /** Real NFL schedule note (bye, playoff-week matchups); "" when nothing notable. */
  schedule_note?: string;
  bye_week?: number | null;
  /** Display-only role flag from modules/usage_trends.py (never feeds the score, rank or bid).
   * `usage_flag_status` says why `usage_flag` is null: "unavailable" = no weekly stats were loaded. */
  usage_flag?: Pick<UsageFlag, "key" | "label" | "tone" | "explanation"> | null;
  usage_flag_status?: string;
  /** True for a Free caller: the server omitted usage_flag (advanced usage is Pro). */
  usage_locked?: boolean;
  /** "Add X, drop Y" (modules.drop_candidates). Absent when drops could not be computed: see model_status. */
  drop_suggestion?: DropSuggestion;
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
  ok: boolean;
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
  /** Already computed server-side for injury_replacement_fit's own filter
   * — see GET .../waivers' docstring. Optional: absent on the two early
   * "nothing to show" return paths (no player data / no free agents). */
  injured_starters?: number;
  injury_positions?: string[];
  /** Sleeper's authoritative settings.waiver_budget / waiver_budget_used
   * (modules/faab.py), already computed server-side for each priority
   * add's own FAAB guidance — now also exposed as its own field. Absent
   * on the two early "nothing to show" return paths. */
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
  entitlement: { is_premium: boolean };
  /** Free only: advanced usage (chips, "Usage:" lines, role-change drop reasons) is withheld; drives the teaser. */
  usage_gate?: UsageGate | null;
  /** Shared roster-value model (modules.roster_value_model). Null when it failed: see model_status. */
  needs_model?: NeedsModel | null;
  roster_state?: RosterState | null;
  droppable_players?: DroppablePlayers | null;
  model_status?: ModelStatus;
  reason: string;
}

/** Why a projection is what it is with respect to weather (modules.game_weather).
 * Present for an upcoming game inside the forecast window; absent means show nothing. */
export type WeatherStatus = "outdoor" | "retractable" | "dome" | "unavailable" | "loading";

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
  role: "start" | "over";
  player: string | null;
  status: WeatherStatus | null;
  applied: boolean;
  label: string;
  reason: string | null;
}

/** This week's per-game projection (modules.player_projections.
 * project_player_week, trimmed server-side by _projection_summary_dict) —
 * mirrors mobile's PlayerWeekProjection (mobile/src/lib/api.ts), the
 * reference implementation for every endpoint that surfaces one. The
 * server deliberately omits `basis` (recency-weighted internals) before
 * this ever reaches a client, so this type only declares the fields that
 * are actually ever present on the wire. */
export interface PlayerWeekProjection {
  status:
    | "ok"
    | "bye_week"
    | "no_opponent"
    | "no_schedule_data"
    | "insufficient_player_data"
    | "unsupported_position"
    | "unknown_player"
    | "no_team";
  point_estimate: number | null;
  /** Mean-calibrated twin of point_estimate: what team totals and the win probability sum. */
  mean_estimate?: number | null;
  low: number | null;
  high: number | null;
  confidence: "low" | "medium" | "high" | null;
  opponent: string | null;
  /** Forecast weather and its adjustment; absent when no forecast is available. */
  weather?: PlayerWeekWeather | null;
  /** Present only when his chance to play really lowered the estimate (Questionable, Doubtful); absent otherwise. */
  availability?: { applied: boolean; chance: number; label: string | null } | null;
}

/**
 * A suggested starter on the weekly Matchup page — mirrors mobile's
 * MatchupStarter (mobile/src/lib/api.ts). `score` is the same season-long
 * value/opportunity signal the rest of the app uses, deliberately NOT a
 * weekly points projection (see SEASON_VALUE_BASIS_LABEL in
 * services/mobile_api_service.py) — `why` explains the suggestion in those
 * same season-form terms only.
 */
export interface MatchupStarter extends LineupPlayer {
  why: string;
  /** This week's per-game projection, reusing the exact same projection
   * real_starters already carry — null only when the backend had no
   * live lineup context to enrich from (see services.mobile_api_service's
   * _matchup_side docstring). coridian_, 2026-10-17: "everyy player on the
   * matchup screen needs a projection." */
  projection: PlayerWeekProjection | null;
  /** This player's real points this week from Sleeper's `players_points`
   * (bench included), so the Suggested view scores live too. Null before
   * Sleeper posts lineups. Optional: absent on older payloads. */
  actual_points?: number | null;
  /** Same per-game signals a real starter carries — see MatchupRealStarter. */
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
export type MatchupGameStatus = "scheduled" | "in_progress" | "final";

/**
 * A player Sleeper reports as ACTUALLY starting this week for this roster —
 * real data, not a recommendation. Mirrors mobile's MatchupRealStarter.
 * `score` is still the season-value signal (identity/context only);
 * `actual_points` is this starter's real point total scored so far this
 * week (live during in-progress games, final once the week completes).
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
  actual_points: number | null;
  projection: PlayerWeekProjection | null;
  /** Whether THIS player's own NFL game has actually kicked off this week —
   * distinct from `MatchupSide.has_live_data`, which only means Sleeper has
   * locked the week's starters. A starter whose game hasn't started yet
   * still reports `actual_points === 0`, which is NOT a real score — gate
   * on this, never on `actual_points`, before treating 0 as genuine. Null
   * when the signal isn't available (no resolvable team, bye, schedule
   * fetch hiccup) — treat as unknown, never as "started". */
  game_started: boolean | null;
  /** True once nflverse has a final score for this player's game. Null when
   * unknown. Used by the live win probability. */
  game_final?: boolean | null;
  /** Live projected final points (actual + remaining projection, pace-adjusted, 0 more after an injury exit); null unless his game is in progress. */
  projected_final?: number | null;
  /** Real kickoff instant (ISO-8601 UTC) for this player's game, or null. */
  game_kickoff_at?: string | null;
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

  /** "scheduled" / "in_progress" / "final" for this player's own game —
   * null when unknown. Optional: absent on older payloads. */
  game_status?: MatchupGameStatus | null;
  /** The league lineup slot he fills (Sleeper's roster_positions, mapped to
   * the suggested lineup's slot names: QB/RB/WR/TE/FLEX/WR/RB/SUPER_FLEX/K,
   * plus DEF and IDP slots as Sleeper spells them). */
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
  starters_basis: "suggested_optimal_lineup";
  /** What this side's suggested lineup ranked on — "weekly_projection" in
   * season (byes/ruled-out never start). Absent from older API builds. */
  lineup_basis?: LineupBasis;
  lineup_basis_label?: string;
  /** Starting slots left open: nobody eligible this week (bye / ruled out). */
  open_slots?: string[];
  /** This roster's ACTUAL current-week lineup, straight from Sleeper's own
   * matchup payload — may differ from `starters` above. Empty when
   * `has_live_data` is false. */
  real_starters: MatchupRealStarter[];
  /** This roster's real point total for the week. Null when `has_live_data`
   * is false. */
  real_points: number | null;
  /** False when Sleeper hasn't populated a real lineup for this roster yet
   * this week (matchup not started / not locked). Render `real_starters`/
   * `real_points` ONLY when this is true — otherwise they're empty/null by
   * design, not a real 0. */
  has_live_data: boolean;
  real_starters_basis: "sleeper_actual_lineup";
  /** Starting slots this roster left unfilled in Sleeper (an "Empty" row). */
  real_empty_slots?: string[];
}

/** One position's expected-points edge between two lineups — each starter
 * at his real position, real points once his game started, projection
 * before. `unmodeled` starters had no usable number and add nothing. */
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
  /** Expected points (same figure as the win probability); null when the
   * player isn't modeled. 0 for a bye-week or ruled-out starter. */
  points: number | null;
  projection_status: PlayerWeekProjection["status"] | null;
  injury_label: string;
  weather_reason?: string | null;
}

/** One "start X over Y" change turning the actual Sleeper lineup into the
 * suggested one. FantasyDesk can't set Sleeper lineups — a planner only. */
export interface MatchupSuggestedMove {
  slot: string;
  start: MatchupMovePlayer;
  /** Null when X fills an empty slot. */
  over: MatchupMovePlayer | null;
  over_reason: "bye_week" | "ruled_out" | "empty_slot" | null;
  gain: number | null;
  /** Set when X has no projection and is shown only because the slot has no modeled alternative. */
  start_note?: string | null;
  /** Forecast-weather reasons behind this move (empty/absent: show nothing). */
  weather_notes?: MatchupWeatherNote[];
  /** True once either player's game has kicked off (Sleeper locks it). */
  locked: boolean;
  /** Projected / low / high for both players plus the win-probability lean. */
  range?: MoveRange | null;
}

export type MatchupGameState = "pregame" | "live" | "between_games" | "final";

export interface MatchupComparison {
  my_season_value: number;
  opponent_season_value: number;
  margin: number;
  edge: "you" | "opponent" | "even";
  headline: string;
  basis: "season_value";
  basis_label: string;
}

/** This week's REAL score comparison, from Sleeper's own live points. Null
 * until both sides have `has_live_data`. */
export interface MatchupRealComparison {
  my_points: number;
  opponent_points: number;
  margin: number;
  edge: "you" | "opponent" | "even";
  basis: "sleeper_actual_lineup";
  basis_label: string;
}

/** modules.matchup_win_probability.compute_live_win_probability's output —
 * a real Normal-difference model over each side's real_starters (actual
 * points once a game's started, this week's projection otherwise), never
 * a guessed 50/50. `available` is false (not a fabricated number) when
 * either side's modeled coverage is below the documented floor — see that
 * module's own docstring for why. */
export interface MatchupWinProbability {
  available: boolean;
  reason?: "no_starters" | "insufficient_coverage";
  /** 0-1, this user's own side's win chance. */
  probability?: number;
  my_projected_total?: number;
  opponent_projected_total?: number;
  coverage?: { my: number; opponent: number };
  /** Starters counted at a replacement-level week (no projection data). */
  imputed_starters?: { my: number; opponent: number };
  /** Plain-words caveat when `imputed_starters` is set. */
  note?: string;
}

export interface MatchupResponse {
  /** ISO time of last-known provider data served after a failed refresh; absent on live data. */
  sleeper_data_as_of?: string;
  /** Where this team stands in the league's real playoff bracket; null on not-ready states, "unknown" when unreadable. */
  playoff_bracket?: PlayoffBracket | null;
  ok: boolean;
  /** Sleeper's current week (league settings.leg) — null when the league
   * hasn't started one. */
  week: number | null;
  my_team: MatchupSide | null;
  opponent: MatchupSide | null;
  comparison: MatchupComparison | null;
  /** Real current-week score comparison — null when either side lacks live
   * data yet. */
  real_comparison: MatchupRealComparison | null;
  win_probability: MatchupWinProbability | null;
  /** From every real starter's own NFL game; null when unknown. LIVE shows
   * only for "live". Optional: absent on older payloads. */
  game_state?: MatchupGameState | null;
  /** `actual` is null until both sides have a real Sleeper lineup. */
  position_edges?: { actual: MatchupPositionEdge[] | null; suggested: MatchupPositionEdge[] } | null;
  /** Null until Sleeper has your actual lineup to diff against. */
  suggested_moves?: MatchupSuggestedMove[] | null;
  open_slots?: string[];
  basis: "season_value";
  basis_label: string;
  reason: string;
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
export interface MatchupWhatIfSlot {
  slot: string;
  player_id: string | null;
}

export interface MatchupWhatIfBullet {
  tone: "pro" | "con" | "neutral";
  text: string;
}

/** One roster player who could fill the slot being edited, with pros and
 * cons computed server-side (modules.matchup_what_if). Bye / out / locked
 * players come back with `selectable: false`. */
export interface MatchupWhatIfCandidate {
  player: MatchupStarter;
  selectable: boolean;
  /** True when this player is already in the lineup (he would trade places). */
  currently_starting?: boolean;
  blocked_reason: "bye" | "out" | "locked" | null;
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

export type RosterRelationship = "starter" | "bench" | "taxi" | "ir" | null;

/** A second named player on a general-News item that resolved to exactly
 * two distinct players (e.g. a two-player trade) — modules.news.
 * _attach_general_news_player_identity's `matched_players` shape. Position/
 * team are omitted from the JSON entirely (not sent as null) whenever that
 * player's row carries no value, so both stay optional here. */
export interface NewsPlayerIdentity {
  matched_player: string | null;
  matched_player_id: string | null;
  matched_player_position?: string | null;
  matched_player_team?: string | null;
}

/** One curated NFL news item — base shape shared by GET /v1/news (the
 * general, non-roster-scoped feed, Revision 10) and GET .../alerts (the
 * roster-scoped feed below, via AlertItem extends NewsItem) rather than two
 * independently drifting copies of the same seven fields. Mirrors mobile's
 * NewsItem (mobile/src/lib/api.ts).
 *
 * matched_player/_id/_position/_team describe the single player an item
 * resolved to; matched_players carries both when it resolved to exactly
 * two instead (see NewsPlayerIdentity) — the general feed can set either,
 * Alerts' roster-scoped feed only ever sets the single-player fields. */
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
  matched_player?: string | null;
  matched_player_id?: string | null;
  matched_player_position?: string | null;
  matched_player_team?: string | null;
  matched_players?: [NewsPlayerIdentity, NewsPlayerIdentity];
}

export interface NewsFeedStatus {
  /** ok | warming_up (nothing cached yet) | stale (nothing recent). */
  state: "ok" | "warming_up" | "stale";
  last_updated_ts: number;
  message: string;
}

export interface NewsResponse {
  ok: boolean;
  items: NewsItem[];
  status?: NewsFeedStatus;
}

/** One roster-relevant news item — mirrors mobile's AlertItem (mobile/src/
 * lib/api.ts), the reference implementation for GET .../alerts. That
 * endpoint's own docstring is explicit that this is "one league's feed,
 * not the web app's full Alerts notification system" (Streamlit's
 * modules/alerts_activity.py timeline, which also folds in the Dashboard-
 * style action-item inbox with its own trade_hub/waivers/my_team/rankings
 * destinations) — read state here is real, but there is no destination
 * routing to port: every item's only two CTAs are the source article link
 * and the matched player's identity, same as mobile's screen. */
export interface AlertItem extends NewsItem {
  alert_key: string;
  read: boolean;
  matched_player: string | null;
  matched_player_id: string | null;
  // Sourced from the same roster slice matched_player_id resolves against —
  // null whenever the matched name isn't resolvable against the current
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
  | ""
  | "no_sleeper_username_linked"
  | "sleeper_user_not_found"
  | "not_a_member_of_league"
  | "empty_roster"
  | "no_player_data";

export interface AlertsResponse {
  ok: boolean;
  items: AlertItem[];
  reason: AlertsReason;
  /** Weekly roundup pointer card; absent/null offseason or on older backends. */
  roundup_notice?: RoundupNotice | null;
}

/** The single highest-value-score player on a saved league's roster —
 * mirrors mobile's PortfolioTopAsset (mobile/src/lib/api.ts). Lean on
 * purpose: just enough for a "standout asset" line, no new valuation math. */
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
 * same per-league summary GET .../dashboard already builds
 * (modules.dashboard_engine.build_league_summary), condensed to what a
 * compact card needs. `top_items` is the already-ranked/deduped "Next
 * Move" signal list (PORTFOLIO_MAX_SIGNALS = 3 — a roster player's value
 * trending down, an injury, a live news story, actionable waiver info,
 * whichever are genuinely true for this team right now), the same
 * BriefingItem shape Today's Game Plan's GamePlanCard already renders.
 * `top_item` is just that list's first entry, kept for callers that only
 * need the single headline. Mirrors mobile's PortfolioLeague exactly.
 */
export interface PortfolioLeague {
  league_id: string;
  league_name: string;
  team_name: string;
  team_avatar_url: string;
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
  top_item: BriefingItem | null;
  top_items: BriefingItem[];
}

/** A saved league whose summary couldn't be built this time — Portfolio
 * shows every league that DID succeed rather than blanking the whole
 * screen over one broken league. */
export interface PortfolioFailedLeague {
  league_id: string;
  league_name: string;
  reason: string;
}

/** Shared shape for every Premium-only endpoint's Free-tier response —
 * Portfolio, GM Plan, and Trade Finder all return this same {title, body}
 * instead of each inventing its own upsell type. */
export interface PremiumUpsell {
  title: string;
  body: string;
  /** The button word for this person ("Upgrade", "Resubscribe", ...). Older servers omit it. */
  cta?: string;
}

/** @deprecated use PremiumUpsell — kept so existing imports don't break. */
export type PortfolioUpsell = PremiumUpsell;

export interface PortfolioResponse {
  ok: boolean;
  is_premium: boolean;
  lens: string;
  leagues: PortfolioLeague[];
  failed_leagues: PortfolioFailedLeague[];
  /** Present only for a Free caller — Portfolio needs more than the one
   * league Free accounts can save, so Free gets this honest upsell instead
   * of an empty or broken screen. */
  upsell: PremiumUpsell | null;
  reason?: string;
}

/** One saved league as listed by GET /v1/portfolio/leagues — just enough to
 * render a placeholder card and request that league's own row. */
export interface PortfolioSavedLeague {
  league_id: string;
  league_name: string;
}

/** GET /v1/portfolio/leagues — Portfolio's cheap index (Premium gate + the
 * caller's saved leagues, no per-league valuation work). Same gate/upsell
 * fields as PortfolioResponse; `leagues`/`failed_leagues` are always empty
 * here — each league's row comes from getPortfolioLeague. */
export interface PortfolioIndexResponse extends PortfolioResponse {
  saved_leagues: PortfolioSavedLeague[];
  /** Archived leagues (only when asked with include_archived; the Leagues page's "Archived (N)" section). */
  archived_leagues?: PortfolioSavedLeague[];
}

/** One player across the caller's leagues (GET /v1/portfolio/exposure). */
export interface PortfolioExposurePlayer {
  player_id: string;
  name: string;
  position: string;
  team: string;
  leagues_owned: number;
  league_names: string[];
  leagues: { league_id: string; league_name: string; value: number }[];
  share_of_leagues: number;
  value: number;
  share_of_value: number;
}

export interface PortfolioExposure {
  league_count: number;
  player_count: number;
  total_value: number;
  players: PortfolioExposurePlayer[];
  by_position: { position: string; value: number; share_of_value: number; roster_spots: number }[];
  concentration: {
    top_n: number;
    top_share_of_value: number;
    top_players: { player_id: string; name: string; value: number }[];
  };
}

/** GET /v1/portfolio/exposure — Pro. A Free caller gets `upsell` and no `exposure`.
 * ESPN leagues (and any that can't be read) come back in `skipped_leagues`. */
export interface PortfolioExposureResponse {
  ok: boolean;
  is_premium: boolean;
  lens: string;
  exposure: PortfolioExposure | null;
  skipped_leagues: PortfolioFailedLeague[];
  upsell: PremiumUpsell | null;
  reason?: string;
}

/** GET /v1/portfolio/leagues/{leagueId} — one saved league's Portfolio row.
 * Exactly one of `league` / `failed_league` is set for a Premium caller. */
export interface PortfolioLeagueResponse {
  ok: boolean;
  is_premium: boolean;
  lens: string;
  league: PortfolioLeague | null;
  failed_league: PortfolioFailedLeague | null;
  upsell: PremiumUpsell | null;
  /** Headline-first answer (`deferSignals`): `league.top_item(s)` are empty
   * because the signals are still being computed; absent on a complete row. */
  signals_pending?: boolean;
}

/** GM Plan — a season-arc roadmap: where the caller stands, their best
 * trade paths, and their roster construction, framed by their declared
 * Team Situation stance (modules.team_stance — Rebuilding/Competing/
 * Balanced; NOT the separate GM Stance/team-strategy system). Every item
 * traces to an already-computed signal server-side (see modules.gm_plan);
 * when a focus area has no real signal it says so honestly via
 * `watch_for` instead of inventing advice. Mirrors mobile's GmPlanResponse
 * (mobile/src/lib/api.ts) but declared fresh here rather than imported,
 * since this app's TradeAsset (below) already covers the give/get asset
 * shape GET .../gm-plan's trade items carry on send_assets/receive_assets
 * (modules.gm_plan's visual-identity fix, PR #1047) — mobile's own type
 * hasn't been updated to declare those fields yet, but the wire payload
 * already has them. */
export type GmPlanSeasonPhase =
  | "early_season"
  | "trade_deadline_approach"
  | "post_deadline"
  | "playoff_push"
  | "season_over"
  | "offseason_adjacent";

export type GmPlanFocusStatus = "signal_found" | "no_signal";

export interface GmPlanRankItem {
  label: string;
  rank: number;
  total_teams: number | null;
  tied: boolean;
  source: string;
  relative_weak_spot?: boolean;
}

export interface GmPlanRecordItem {
  label: "Record";
  wins: number | null;
  losses: number | null;
  ties: number | null;
  source: string;
}

/** Same already-cached rest-of-season Monte Carlo simulation the standalone
 * Playoff Odds screen renders (see PlayoffOddsTeam) — looked up for the
 * caller's own roster and surfaced as a "Where You Stand" fact. Omitted
 * entirely (not sent) when that simulation isn't ready yet for this league. */
export interface GmPlanPlayoffOddsItem {
  label: "Playoff Odds";
  playoff_probability: number;
  median_seed: number | null;
  clinched: boolean;
  eliminated: boolean;
  source: string;
}

/** modules.gm_plan._trade_focus_area's trade-opportunity item.
 * send_assets/receive_assets are the SAME raw TradeAsset dicts Trade Hub's
 * own cards render (modules.compact_fantasy_assets) — reused here rather
 * than re-derived, so this page can show real give/get player identity
 * (OvrGauge/PositionBadge) instead of name-only text. Both are empty
 * arrays (never missing) when the underlying idea carried no asset detail. */
export interface GmPlanTradeItem {
  partner_team_name: string;
  my_player: string;
  their_player: string;
  my_player_id: string;
  their_player_id: string;
  /** The receive-side player's injury tag (modules.rankings.
   * injury_display_label), '' when healthy or unknown. Never fabricated. */
  their_player_injury_display: string;
  rationale: string;
  trade_confidence_label: string;
  priority: number | null;
  send_assets: TradeAsset[];
  receive_assets: TradeAsset[];
  trade_gain: number | null;
  source: string;
}

/** One already-identified player inside a GmPlanInjuryItem —
 * modules.rankings.summarize_team_injuries' top_injury_impact_players,
 * capped to the positions actually driving injury_need_positions. */
export interface GmPlanInjuredPlayer {
  asset_type: "player";
  player_id: string;
  name: string;
  position: string;
  team: string;
  injury_status: string;
  player_tier: string;
}

/** The connectivity-audit fix's one new "Roster Construction" fact: a
 * significant injury at an active/starting roster spot with no healthy
 * bench cover. Only ever present when modules.gm_plan found real
 * uncovered exposure — never a fabricated "all clear". */
export interface GmPlanInjuryItem {
  label: "Injury Exposure";
  health_flag: string;
  injured_starters: number;
  injury_need_positions: string[];
  injured_players: GmPlanInjuredPlayer[];
  summary: string;
  source: string;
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
  tone: "success" | "muted" | "accent";
}

export type GmPlanFocusItem =
  | GmPlanRankItem
  | GmPlanRecordItem
  | GmPlanPlayoffOddsItem
  | GmPlanTradeItem
  | GmPlanInjuryItem
  | GmPlanOutlookItem;

export interface GmPlanFocusArea {
  key: "standing" | "trade_opportunities" | "roster_construction" | "team_outlook";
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
  /** GM Plan is Premium-only (matches app.py's render_gm_plan... gate) — a
   * Free caller gets `quiet: true` plus `upsell` instead of a real roadmap. */
  is_premium: boolean;
  upsell: PremiumUpsell | null;
  season_phase?: GmPlanSeasonPhase;
  season_phase_label?: string;
  team_stance?: string;
  team_stance_label?: string;
  headline?: string;
  focus_areas: GmPlanFocusArea[];
  trade_window?: TradeWindow;
}

/** One position-relevant raw season stat on a RankedPlayer (Players'
 * Madden-style stat sort, Revision 20) — mirrors
 * modules.player_quick_view.rankings_stat_entries_for_row's output exactly:
 * `key` is a stable slug safe to use as a sort id, `value` is already
 * normalized for display (a "share" format is 0-100, not a 0-1 fraction),
 * and `percentile` (1-100) is omitted (`null`) below
 * modules.player_quick_view.PERCENTILE_MIN_POOL — same gate the OVR badge
 * uses, so "no reliable comparison" never renders as a precise-looking
 * number. A label is simply absent from a player's `stats` array when they
 * have no real value for it (e.g. "Pass Att" for a RB) rather than a 0. */
export interface RankedPlayerStat {
  key: string;
  label: string;
  value: number;
  format: "count" | "yards" | "td" | "points" | "ppg" | "share" | "rate";
  percentile: number | null;
}

/** League-adjusted player rankings (GET .../rankings) — mirrors mobile's
 * RankedPlayer (mobile/src/lib/api.ts) exactly, the reference shape for
 * this endpoint. Watchlist (Revision 11) is this app's first caller; a
 * future Players/Player Detail page should reuse this same type rather
 * than hand-rolling a second one. */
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
  overall_rating?: number | null;
  /** Position-relevant raw stats + percentiles (Players' Madden-style stat
   * sort) — see RankedPlayerStat above. Only populated by GET .../rankings
   * (not the single-player GET .../players/{id}/rank lookup); absent/empty
   * everywhere else, same fail-open contract as `usage_trend`. */
  stats?: RankedPlayerStat[];
  /** Weekly-recency usage read, already on every GET .../rankings row (null below its sample gate). */
  usage_trend?: UsageTrend | null;
}

export interface LeagueRankingsResponse {
  ok: boolean;
  players: RankedPlayer[];
}

/** One defender's IDP model value (GET .../idp/values). `value` is on the
 * same 0-10,000 scale as offensive values but is a model estimate, not a
 * market price. */
export interface IdpValueRow {
  player_id: string;
  name: string;
  position: string;
  family: "DL" | "LB" | "DB";
  team: string | null;
  age: number | null;
  injury_status: string | null;
  value: number;
  ppg: number;
  projected_points: number;
  points_over_replacement: number;
  confidence: "high" | "medium" | "low";
  idp_rank: number;
}

/** A defender projected below this league's replacement level: listed so he
 * can be picked as a trade asset, with no value (shown as a dash). */
export interface IdpBelowReplacementRow {
  player_id: string;
  name: string;
  position: string;
  family: "DL" | "LB" | "DB";
  team: string | null;
  age: number | null;
  injury_status: string | null;
  value: null;
}

/** GET .../leagues/{id}/idp/values - `idp: false` (and no rows) for any
 * league that does not start defenders. */
export interface LeagueIdpValuesResponse {
  ok: boolean;
  idp: boolean;
  players: IdpValueRow[];
  /** Defenders projected but not above this league's replacement level. */
  below_replacement_ids?: string[];
  /** Only with `includeBelow`. */
  below_replacement_players?: IdpBelowReplacementRow[];
  unscored_keys?: string[];
  reason?: string;
  method?: string;
}

/** A saved Watchlist row (GET/POST/DELETE/PATCH .../gm-targets) —
 * preference data only (identity + the one user-set `untouchable` flag);
 * name/position/team/rank are joined client-side from LeagueRankingsResponse,
 * the same client-side-join contract mobile's GmTargetsScreen.tsx already
 * uses against this exact pair of endpoints (no duplicate enrichment logic
 * written here — see modules/gm_targets.py for the real source of truth). */
export interface GmTarget {
  player_id: string;
  source_surface: string;
  created_at: string | null;
  untouchable: boolean;
}

export interface GmTargetsResponse {
  ok: boolean;
  targets: GmTarget[];
  /** This plan's cap on saved targets, and Free's cap (server constants). */
  limit?: number;
  free_limit?: number;
  is_premium?: boolean;
}

export type GmTargetMutationReason = "" | "at_cap" | "not_available" | "not_found";

export interface GmTargetMutationResponse {
  ok: boolean;
  reason: GmTargetMutationReason;
  cap?: number;
}

/** Team Situation (Revision 19) — a durable, user-declared GM stance:
 * Rebuilding/Competing/Balanced (modules/team_stance.py, GET/POST
 * .../team-stance). Mirrors mobile's TeamStance/TEAM_STANCE_OPTIONS
 * (mobile/src/lib/api.ts) exactly, including the option copy. Unlike
 * Streamlit's own route (app.py's "team_stance" page, which can't feed this
 * value into its separate, pre-existing valuation override), this FastAPI
 * endpoint's `strategy` field IS the same real input that already drives
 * Trade Hub/GM Plan/Dashboard's age-curve and pick-value math on this data
 * path (see _fetch_gm_stance_with_set_flag's callers in
 * services/mobile_api_service.py) — so declaring a stance here has the same
 * real effect it does on mobile. */
export type TeamStance = "rebuilding" | "competing" | "balanced";

export const TEAM_STANCE_OPTIONS: Array<{ value: TeamStance; label: string; description: string }> = [
  { value: "rebuilding", label: "Rebuilding", description: "Younger players and draft picks first" },
  { value: "competing", label: "Competing", description: "Prioritize immediate roster impact" },
  { value: "balanced", label: "Balanced", description: "Keep both current value and future flexibility" },
];

export interface TeamStanceResponse {
  ok: boolean;
  stance: TeamStance | "";
  options?: TeamStance[];
  strategy?: string;
}

/** The weekly-recency usage read (modules.rankings.recency_trend_display,
 * mirrored by mobile's UsageTrend) — only the fields Player Compare
 * (Revision 12) renders; null whenever the sample is too thin to narrate,
 * same gate every other surface already honors. */
export interface UsageTrend {
  direction: "up" | "down";
  trend_pct: number;
  confidence_label: string;
  arrow: string;
  tone: "positive" | "negative";
  /** Games in the recent window the percentage compares with the earlier-season baseline. */
  window?: number;
  /** modules.rankings.recency_trend_display's own human-readable scope,
   * e.g. "Weighted last 4 games 55.0 vs 42.0 baseline (6 usable games)." —
   * already computed and returned by the backend, just never declared here
   * before. coridian_, 2026-10-19: "usage needs to specify time period". */
  detail?: string;
}

/** One rolling usage metric from modules/usage_trends.py. Shares are fractions of 1;
 * count metrics are per-game averages. `direction` is decided server-side (tested
 * thresholds), so clients only render it. */
export interface UsageMetric {
  key: string;
  label: string;
  unit: "pct" | "count";
  source: "sleeper" | "nflverse";
  /** Pro only: the server omits the windows, delta and direction for Free (see UsageProfile.gated). */
  last4?: number | null;
  last8?: number | null;
  prior?: number | null;
  season: number | null;
  delta_last4_vs_prior?: number | null;
  direction?: "up" | "down" | "flat" | "unknown";
  games_with_data: number;
  /** Percentile explorer stat key; present on the five pool metrics. */
  explorer_key?: string;
  /** Season-average percentile vs the position pool (omitted when the pool is too thin). */
  percentile?: number | null;
  percentile_note?: string | null;
  season_total?: number;
  last4_total?: number | null;
}

export interface UsageFlag {
  key: "role_expanding" | "role_shrinking" | "positive_regression" | "unsustainable" | "injury_affected";
  label: string;
  tone: "positive" | "negative" | "neutral";
  explanation: string;
  evidence_metrics: string[];
}

/** model.usage_profile — shared rolling-usage read (modules/usage_trends.py). */
/** Server-side Pro gate marker (modules/usage_trends.py PRO_GATE): what Pro unlocks, static copy. */
export interface UsageGate {
  gated: true;
  required: "pro";
  unlocks: string[];
  upsell: { title: string; body: string; cta?: string };
}

export interface UsageProfile {
  status: "ok" | "building_sample" | "low_usage" | "no_data" | "not_covered" | "unavailable" | "free" | "pro_required";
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

/** GET /v1/players/{id}/weekly-stats — per-week PPR points + snap share for
 * one player/season, mirrors mobile/src/lib/api.ts's identically-named
 * types byte-for-byte (same `services/mobile_api_service.py` response both
 * clients read). Powers Player Compare's "Points By Week" dual chart
 * (Revision 14): no new backend surface, this endpoint already existed for
 * mobile's Player Detail chart and app.py's own Points By Week section. */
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

/** GET /v1/players/{id}/quick-view's `model` field — the same composite
 * Market/Opportunity/Scarcity/Role/Age/Confidence breakdown mobile's
 * PlayerDetailScreen ModelSection and app.py's Player Quick View dialog both
 * render for one player, reused (never recomputed) for Player Compare's
 * head-to-head rows and for the shared PlayerQuickView modal (Revision 22).
 * `market_rating`/`opportunity_rating`/`scarcity_rating`/`role_rating`/
 * `durability_rating` are the same four composite inputs (plus a durability
 * read) re-expressed on the 0-99 OVR-ring scale — see
 * modules.player_quick_view.sub_ratings — spread into this same dict by
 * _project_player_model server-side; absent fields are always present as
 * keys (nullable), never missing. */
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
  /** Rolling last-4/last-8 usage and role flags; always present from the server, optional for older cached payloads. */
  usage_profile?: UsageProfile | null;
  /** coridian_, 2026-10-19: predicting a role change before it's obvious
   * from games played/injury status — a plain-language note when this
   * player's Sleeper depth_chart_order moved at least one spot since the
   * last players.db refresh (modules.depth_chart_history). Null when
   * there's no prior snapshot yet or the move is too small to state. */
  depth_chart_note: string | null;
  decision_fit_narrative: string | null;
  market_rating?: number | null;
  opportunity_rating?: number | null;
  scarcity_rating?: number | null;
  role_rating?: number | null;
  durability_rating?: number | null;
}

/** One stat row inside QuickViewSeason/QuickViewStats — mirrors
 * modules.player_quick_view.StatItem / mobile's QuickViewStatItem exactly.
 * `percentile` (1-100, within the player's position pool) is null whenever
 * the comparison pool was too thin to rank against
 * (modules.player_quick_view.PERCENTILE_MIN_POOL) — never a fabricated
 * number. */
export interface QuickViewStatItem {
  label: string;
  value: string;
  note: string;
  tone: string;
  percentile: number | null;
}

/** One season's stat breakdown — mirrors
 * modules.player_quick_view.SeasonStatView / mobile's QuickViewSeason. */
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

/** GET /v1/players/{id}/quick-view's `stats` field — mirrors
 * modules.player_quick_view.PlayerQuickViewStats / mobile's QuickViewStats.
 * `overall_rating` (0-99, the player's value_score percentile at their
 * position re-expressed on the 2K "OVR" scale) and `prime_window` are both
 * null under the same thin-pool gate as every StatItem.percentile above. */
export interface QuickViewStats {
  seasons: QuickViewSeason[];
  college: QuickViewStatItem[];
  college_available: boolean;
  career_totals_available: boolean;
  position: string;
  overall_rating: number | null;
  prime_window: Record<string, unknown> | null;
}

/** GET /v1/players/{id}/quick-view's `bio` field — mirrors
 * modules.player_quick_view.ExecutiveSnapshot / mobile's QuickViewBio.
 * Every field is already-normalized display text (or "" when unavailable),
 * never a raw unformatted column value. */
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

export interface QuickViewResponse {
  ok: boolean;
  adp?: QuickViewAdp | null;
  /** Points per game in the league the pop-up was opened from; null or missing = show the PPR number. */
  league_ppg?: number | null;
  stats: QuickViewStats | null;
  bio: QuickViewBio | null;
  model: QuickViewModel | null;
  /** Server-resolved identity (valued row, else Sleeper's directory) so a
   * caller that opened the view with sparse identity never shows "FA". */
  identity?: QuickViewIdentity | null;
  reason: "" | "not_found";
}

/** Present only when the player's status is not healthy; every field is what
 * the data carries (return_note is the honest "No return date reported"). */
export interface PlayerAvailability {
  status: string;
  label: string;
  severity: "out" | "doubt" | "question" | "other";
  unavailable: boolean;
  body_part: string | null;
  report: string | null;
  return_note: string;
}

export type { DepthChartData, DepthChartEntry, InjuryRecordData, InjurySeasonSnapshots, InjurySnapshotWeek } from "@/lib/playerDepthInjury";

export interface PlayerNewsResponse {
  ok: boolean;
  items: NewsItem[];
  /** Most recent injury item (<=30d) from the full matched pool, or null.
   * A headline to read, never proof of cause. */
  injury_item: NewsItem | null;
  /** Pagination (absent on an older server): matched items, more pages, next offset. */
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

/** GET /v1/players/{id}/awards' response — mirrors
 * modules.player_awards.PlayerBadge / mobile's PlayerAward. Deterministic,
 * verified fantasy-performance badges only — never invented, never
 * AI-generated, never presented as an official NFL honor. Empty `awards`
 * means no qualifying season on file, not an error. */
export interface PlayerAward {
  badge_id: string;
  category: string;
  family: string;
  title: string;
  short_label: string;
  tier: "gold" | "silver" | "bronze" | null;
  season: number | null;
  rank: number | null;
  metric_value: number | null;
  description: string;
  occurrence_count: number;
}

export interface PlayerAwardsResponse {
  ok: boolean;
  awards: PlayerAward[];
  reason: "" | "not_found";
}

/** GET /v1/players/{id}/career — the real multi-season resume, powering the
 * Player Profile page's Career tab (the "PQV parity gap" — see
 * docs/roadmap.md and PlayerQuickView.tsx's own header doc comment).
 * Mirrors mobile's CareerKeyStat/CareerSeason/CareerResponse
 * (mobile/src/lib/api.ts) byte-for-byte; same endpoint, same
 * services/mobile_api_service.py response. Unlike GET .../quick-view's
 * `stats.seasons` (always a single-current-season tuple by design — see
 * QuickViewStats's own docstring), this returns every season on file. */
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

/** GET /v1/players/{id}/schedule — the season's real game-by-game schedule
 * (opponent, market lines, final scores once played, and a per-week
 * projection for games not yet played), powering the Player Profile page's
 * Schedule tab. Mirrors mobile's PlayerWeekProjection/ScheduleWeek/
 * ScheduleResponse (mobile/src/lib/api.ts) byte-for-byte; same endpoint,
 * same services/mobile_api_service.py response. `opponent_defense_tier` is
 * real points-allowed data (modules.nfl_schedule.team_defense_strength),
 * never a per-player grade — display only, never used to adjust this
 * player's own value or rankings. */
export interface PlayerWeekProjection {
  status:
    | "ok"
    | "bye_week"
    | "no_opponent"
    | "no_schedule_data"
    | "insufficient_player_data"
    | "unsupported_position"
    | "unknown_player"
    | "no_team";
  point_estimate: number | null;
  low: number | null;
  high: number | null;
  confidence: "low" | "medium" | "high" | null;
  opponent: string | null;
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
  opponent_defense_tier: "tough" | "average" | "weak" | null;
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

/**
 * League Recaps / History (Revision 13) — mirrors mobile's RecapStory/
 * WeeklyRecap/RecapResponse types (mobile/src/lib/api.ts) exactly; both
 * clients read the identical GET /v1/leagues/{id}/recap response built by
 * modules.league_recaps.build_weekly_recap. `history_filter` is this web
 * app's own addition on top of the mobile shape (modules/league_recaps.py's
 * story payload already carries it) so the History deep-link affordance
 * (recap_story_html's data-route) has something to route with.
 */
export interface RecapStory {
  story_type: string;
  title: string;
  summary: string;
  glyph: string;
  primary_team: string;
  secondary_team: string;
  primary_roster_id: string;
  secondary_roster_id: string;
  players: string[];
  metric_label: string;
  metric_value: string;
  history_week: number;
  confidence: string;
  editorial_label?: string;
  history_filter?: string;
  /** Trade stories: every participating team (3+ team trades carry all). */
  team_count?: number;
  sides?: { team_name: string; roster_id: string; assets?: RecapTradeAsset[] }[];
  /** Trade stories: the full asset lists of the first two sides (older payloads; `sides` carries every team). */
  left_assets?: RecapTradeAsset[];
  right_assets?: RecapTradeAsset[];
  value_lenses?: { lens: string; label: string; note: string }[];
  /** Matchup stories: the recorded final scores. */
  winner_points?: number;
  loser_points?: number;
  /** Waiver stories: the added player (player_id, position, team) when the transaction recorded one. */
  player_assets?: RecapTradeAsset[];
}

export interface RecapTradeAsset {
  kind: "player" | "pick";
  name: string;
  player_id?: string;
  position?: string;
  team?: string;
  label?: string;
  season?: string;
  round?: number;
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
  ok: boolean;
  recap: WeeklyRecap | null;
  reason: "" | "no_completed_week";
  max_completed_week: number;
  /** Present when requested with `me`: the signed-in user's roster id ("" when unresolved). */
  my_roster_id?: string;
}

/** One side of a History transaction — modules.league_history.normalize_transaction's
 * `sides[]` shape, verbatim. */
export interface HistoryAsset {
  kind: "player" | "pick";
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
 * output, verbatim (grade_trade for `kind === "trade"`, grade_waiver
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
  status?: "not_tracked";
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

export interface HistoryTransaction {
  transaction_id: string;
  season: string;
  league_id: string;
  week: number;
  timestamp: number;
  type: "trade" | "waiver" | "free_agent";
  draft_picks: HistoryAsset[];
  sides: HistorySide[];
  grade: HistoryGrade | null;
}

export interface HistorySeason {
  league_id: string;
  season: string;
  name: string;
}

export type HistoryReason = "" | "no_history";

export interface HistoryResponse {
  ok: boolean;
  seasons: HistorySeason[];
  selected_league_id: string;
  transactions: HistoryTransaction[];
  reason: HistoryReason;
}

/**
 * League Recaps / History — Storylines tab (Revision 15). Mirrors
 * modules.league_storylines.build_league_storylines's output verbatim; the
 * new GET .../storylines endpoint is a thin wrapper that calls it with the
 * current season's normalized History transactions, the same input shape
 * the Streamlit Storylines tab (modules/league_storylines_ui.py) builds
 * from modules.league_history_ui.cached_season_history_payload. No award
 * selection/ranking math lives in this client — only display formatting.
 */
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

// Draft Center (Revision 14) — GET .../draft-center's Overview pane only
// (your own draft stance + league-wide decision/partner cards); see that
// endpoint's own docstring for why Current Draft/History (live draft board)
// and Scouting are real, separate surfaces not covered here or by mobile's
// DraftCenterScreen.tsx, which this page mirrors exactly.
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

// Every draft pick asset in the league, with its full PQV-style valuation
// breakdown — shared verbatim with mobile's Pick Detail screen and the
// mobile Trade Analyzer's Players/Picks roster browser (see GET
// .../draft-picks's own docstring). This page only reads the identity/
// value fields (score, round, tier, projected range, confidence); the rest
// of the breakdown is forwarded but unused here, same restraint mobile's
// DraftCenterScreen.tsx (as opposed to its PickDetailScreen) takes.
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
  tier_bucket?: string | null;
  base_score?: number | null;
  years_out?: number | null;
  future_discount?: number | null;
  team_modifier?: number | null;
  format_multiplier?: number | null;
  class_strength_multiplier?: number | null;
  prospect_strength_multiplier?: number | null;
  slot_percentile?: number | null;
  projected_slot_percentile?: number | null;
  early_probability?: number | null;
  mid_probability?: number | null;
  late_probability?: number | null;
  projection_confidence?: number | null;
  projection_source?: string | null;
  is_current_year_pick?: boolean | null;
}

export interface DraftPicksResponse {
  ok: true;
  picks: DraftPickAsset[];
  reason: string;
}

// Trade Analyzer (Revision 15) — raw Sleeper passthrough rosters/users and
// the derived team-profile map, mirroring mobile/src/lib/api.ts's
// LeagueUsersResponse/LeagueRostersResponse/TeamProfile exactly. These three
// already back mobile's own Trade Analyzer roster-browse (who's on which
// team, whose roster to search for the receive side) — no new backend logic,
// only wiring the same GET /users, /rosters, /team-profiles this web app's
// Next.js client had never called before.
export interface LeagueUsersResponse {
  ok: boolean;
  users: Array<Record<string, unknown>>;
}

export interface LeagueRostersResponse {
  ok: boolean;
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
  ok: boolean;
  profiles: Record<string, TeamProfile>;
}

/** The one specific asset a verdict's counter_guidance identified (never a
 * generic suggestion) — modules.trade_offer_analyzer.build_counter_guidance's
 * `action` dict, verbatim. Lets "Build the counter" apply it directly to the
 * package instead of the user re-reading the sentence and hunting for the
 * player themselves. */
export interface TradeCounterAction {
  action: "remove_from_send" | "add_to_receive";
  player_id: string;
  asset_type: string;
  label: string;
}

/** A real alternate package ("Try this instead") the server actually
 * regraded as Fair/Accept — modules.trade_offer_analyzer.build_counter_offer_packages's
 * `_package_entry`, verbatim. Empty on the verdict whenever no clean
 * rebalancing was found; never fabricated client-side. */
export interface TradeAlternatePackage {
  label: string;
  send_assets: TradeAsset[];
  receive_assets: TradeAsset[];
  band: string;
  ui_verdict: string;
  confidence: string;
  value_delta: number;
  /** One-line reason this package is suggested. */
  why?: string;
  /** false = closer than the original offer but still not Fair. */
  clears_bar?: boolean;
  trade_score?: number;
  lineup_points_delta?: number | null;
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

/** modules/trade_offer_analyzer.py's OfferVerdict.to_public_dict(), verbatim
 * — the real accept/decline/counter verdict for a manually-built trade
 * package. Mirrors mobile's TradeVerdict (mobile/src/lib/api.ts) plus
 * `alternate_packages`, which mobile's screen doesn't render but the
 * Streamlit card does (see build_offer_result_card_html's "Try this
 * instead" section) — included here for parity with the page this ports. */
export interface TradeVerdict {
  band: string;
  ui_verdict: "ACCEPT" | "LEAN ACCEPT" | "DECLINE" | "COUNTER" | "FAIR";
  confidence: string;
  rationale: string;
  value_summary: string;
  roster_summary: string;
  strategy_summary: string;
  risk_summary: string;
  counter_guidance: string;
  fit_total: number;
  value_delta: number;
  tone: "accept" | "counter" | "decline" | "fair";
  counter_action?: TradeCounterAction | null;
  alternate_packages?: TradeAlternatePackage[];
  /** Outcome of the counter search ("none" = nothing better exists). */
  counter_search?: { status: "found" | "none" | "error"; message: string };
  /** This-week lineup holes the evaluator found (modules/trade_lineup_impact.py);
   * "critical" = leaves a starting position with no startable player. */
  lineup_warnings?: TradeLineupWarning[];
  /** Heading for `rationale` that matches the verdict direction. */
  rationale_label?: string;
  /** The one number the verdict, confidence, risk text and counters derive
   * from (value balance + posture + expected lineup points). Equals
   * `value_delta` when no lineup model ran (offseason). */
  trade_score?: number;
  /** P(the direction of trade_score is right), 50-100. */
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
}

/** modules/trade_lineup_model.py's `lineup_model` block, verbatim. Additive:
 * absent in the offseason and for older servers. All numbers are expected
 * lineup points over the remaining weeks (league slots, byes, injuries,
 * waiver replacement), never a promise. */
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
  severity: "critical" | "warn";
  headline: string;
  detail: string;
}

export type TradeAnalyzerReason =
  | ""
  | "no_sleeper_username_linked"
  | "sleeper_user_not_found"
  | "not_a_member_of_league"
  | "no_player_data"
  | "empty_roster"
  | "assets_not_found"
  | "assets_unresolved"
  | "fit_unavailable"
  | "weekly_limit_reached";

export interface TradeAnalyzerResponse {
  ok: boolean;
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

/** Trade History (Revision 18) — modules/trade_outcome_results.py's quiet
 * "did it work out?" follow-up, mirrored verbatim from mobile/src/lib/api.ts
 * (TradeOutcomeAssetSummary/TradeOutcomeSummary/TradeOutcomeResultSummary/
 * PastTradeOutcome/TradeOutcomeHistoryResponse). Distinct taxonomy from
 * League Recaps/History's letter grades (modules.transaction_grades) — this
 * only covers trades the user confirmed actually happened, graded by real
 * before/after production + value trend, never a provisional in-flight
 * letter grade. */
export interface TradeOutcomeAssetSummary {
  name: string;
  position: string;
  player_id?: string;
  value_score?: number | null;
}

export interface TradeOutcomeSummary {
  partner_team_name: string;
  send: TradeOutcomeAssetSummary[];
  receive: TradeOutcomeAssetSummary[];
  value_edge_label: string;
  valuation_lens?: string;
}

export interface TradeOutcomeResultSummary {
  status: "ready" | "insufficient_data" | "waiting";
  reason: string;
  /** Plain words for a "waiting" result (no games since the trade yet). */
  message?: string;
  verdict: "worked_out" | "didnt_pan_out" | "mixed" | "neutral" | null;
  verdict_label?: string;
  confidence?: "low" | "medium" | "high";
  days_since_trade: number | null;
  production?: { net_points_ppr: number; avg_net_per_week: number; weeks_counted: number; basis?: string; scoring?: string } | null;
  value?: { sent_delta_pct: number; received_delta_pct: number; net_delta_pct: number } | null;
}

export interface PastTradeOutcome {
  id: string;
  league_id: string;
  partner_team_name: string;
  trade_summary: TradeOutcomeSummary;
  outcome: "yes" | "no" | "didnt_send";
  shared_at: string;
  outcome_recorded_at: string | null;
  result_summary: TradeOutcomeResultSummary | null;
  result_computed_at: string | null;
}

/** "Did this trade happen?" follow-up — GET /v1/trade-outcomes/pending and
 * POST /v1/trade-outcomes/{id}/answer, mirrored from mobile/src/lib/api.ts
 * (PendingTradeOutcome/TradeOutcomeAnswer). Both platforms read and write
 * the same server-side `trade_outcomes` row, so an answer on one device is
 * never asked again on the other. */
export interface PendingTradeOutcome {
  id: string;
  league_id: string;
  partner_team_name: string;
  trade_summary: TradeOutcomeSummary;
  shared_at: string;
}

export interface PendingTradeOutcomesResponse {
  ok: boolean;
  outcomes: PendingTradeOutcome[];
  /** True when the server could not read the table: the empty list is not an answer. */
  could_not_read?: boolean;
}

export type TradeOutcomeAnswer = "yes" | "no" | "didnt_send" | "still_pending";

export interface RecordTradeShareAsset {
  name: string;
  position: string;
  player_id?: string;
  value_score?: number | null;
}

export interface ManagerTendencySignal {
  status: "ok" | "insufficient_data";
  label: string | null;
  summary: string;
  sample_size: number;
  min_sample: number;
  evidence: string[];
}

export interface ManagerTendencySummaryRow {
  roster_id: number;
  team_name: string | null;
  owner_handle: string | null;
  headline: string | null;
  sample: { trades: number; wire_moves: number; seasons: number } | null;
}

export interface ManagerTendenciesSummaryResponse {
  ok: boolean;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
  managers: ManagerTendencySummaryRow[];
}

export interface ManagerRecentTradeAsset {
  kind: "player" | "pick";
  player_id?: string;
  name?: string;
  position?: string;
  team?: string;
  season?: string;
  round?: number | null;
  label?: string;
  original_team?: string;
}

export interface ManagerRecentTrade {
  transaction_id: string;
  season: string;
  week: number;
  date: string;
  partners: string[];
  received: ManagerRecentTradeAsset[];
  sent: ManagerRecentTradeAsset[];
  /** Our retrospective letter for the manager's side; null when not computable. */
  grade: { letter: string; tone: string; confidence: string; timing_label: string; ratio: number | null } | null;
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

export interface ManagerTendenciesDetailResponse {
  ok: boolean;
  is_premium: boolean;
  upsell: { title: string; body: string; cta?: string } | null;
  manager: {
    team_name: string | null;
    owner_handle: string | null;
    headline: string | null;
    sample: { trades: number; wire_moves: number; seasons: number } | null;
    signals: Record<string, ManagerTendencySignal>;
  } | null;
  /** Pro payload only; newest first, max 5. */
  recent_trades?: ManagerRecentTrade[];
}

export interface RecordTradeShareBody {
  partnerTeamName?: string;
  send: RecordTradeShareAsset[];
  receive: RecordTradeShareAsset[];
  valueEdgeLabel?: string;
  valuationLens?: string;
  /** "advice" = a recommended Trade Hub idea; "own" = the user's own Analyzer call. Feeds the track record. */
  source?: "advice" | "own";
  /** The confidence we showed (High / Medium / Low), used to calibrate advice wording later. */
  confidence?: string;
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
  ok: boolean;
  outcomes: PastTradeOutcome[];
  /** True when the server could not read the table: the empty list is not an answer. */
  could_not_read?: boolean;
  /** Older trades remain: ask again with `next_offset`. */
  has_more?: boolean;
  next_offset?: number | null;
}

/** Community Trade Feed (Social/community layer, docs/roadmap.md) — an
 * anonymized "craziest trades this week" feed pulled across ALL users' real
 * leagues, not just the current user's own. Mirrors
 * services/mobile_api_service.py's GET /v1/community/trades /
 * modules/community_trades.py's build_community_feed_items output exactly:
 * never a user_id/league_id/partner_team_name field anywhere in this shape
 * — see that module's docstring for why. production/value reuse
 * TradeOutcomeResultSummary's own field shapes (same underlying
 * modules.trade_outcome_results computation, zero new scoring), so this
 * page can reuse tradeHistoryPresentation.ts's verdictDetailText/
 * verdictToneColorVar/toTradeAssets helpers directly instead of
 * duplicating them. */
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
  verdict: "worked_out" | "didnt_pan_out";
  verdict_label: string;
  confidence: "high";
  production: { net_points_ppr: number; avg_net_per_week: number; weeks_counted: number; basis?: string; scoring?: string } | null;
  value: { sent_delta_pct: number; received_delta_pct: number; net_delta_pct: number } | null;
  occurred_at: string | null;
  /** Emoji -> count. Only emoji present in reaction_emoji ever appear here. */
  reactions: Record<string, number>;
  /** Which of reaction_emoji the SIGNED-IN viewer has reacted with. */
  my_reactions: string[];
}

export interface CommunityTradesResponse {
  ok: boolean;
  trades: CommunityTradeItem[];
  /** The fixed reaction set to render as tappable buttons — emoji-only, no
   * free text, deliberately so this feature needs no moderation layer. */
  reaction_emoji: string[];
}

/** Opt-in shared trade (services/mobile_api_service.py GET
 * /v1/community/shared-trades). Never carries a user id. */
export interface SharedCommunityTrade {
  id: string;
  display_name: string;
  send: SharedCommunityTradeAsset[];
  receive: SharedCommunityTradeAsset[];
  grade: "ACCEPT" | "DECLINE" | "COUNTER" | "FAIR" | string;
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
  asset_type: "player" | "pick";
  name: string;
  position?: string;
  player_id?: string;
  /** Current NFL team abbreviation when known. */
  team?: string;
}

/** available=false means the storage migration has not been applied: hide
 * the feed and the share toggle. */
export interface SharedCommunityTradesResponse {
  ok: boolean;
  available: boolean;
  trades: SharedCommunityTrade[];
  /** false until the reactions storage exists: show no reaction buttons then. */
  reactions_available?: boolean;
  reaction_emoji?: string[];
}

export interface ShareCommunityTradeBody {
  send: TradeAsset[];
  receive: TradeAsset[];
  grade: string;
  band: string;
  why: string;
  display_name: string;
  /** Default true: the trade is posted without a name. Send false to show display_name. */
  anonymous?: boolean;
}

export interface CommunityPreferencesResponse {
  ok: boolean;
  /** "I don't want MY trades to appear in this feed." On by default
   * (false) — see services/mobile_api_service.py's
   * _community_preferences_from_settings. */
  opted_out: boolean;
}

/** Mirrors modules.push_triggers.TOGGLEABLE_PUSH_CATEGORIES exactly — the
 * same four categories mobile's MoreScreen.tsx already lets a user toggle,
 * surfaced here too since the Account page is the first web-next place a
 * user can manage them. */
export type PushCategory =
  | "top_priority"
  | "watch"
  | "recap"
  | "injury"
  | "team_situation"
  | "trade_followup"
  | "lineup_lock"
  | "waiver_reminder"
  | "trade_deadline"
  | "weekly_roundup"
  | "sim_week_ready"
  | "sim_leagues";

/** The on/off key of every push group. `sim_leagues` is there only while the server has Fantasy Sim alerts switched on. */
export type PushCategories = Record<Exclude<PushCategory, "sim_leagues">, boolean> & { sim_leagues?: boolean };

export interface PushPreferencesResponse {
  ok: boolean;
  categories: PushCategories;
}

/** GET/POST /v1/notifications/preferences (modules.notification_prefs):
 * quiet hours, weekly cap, per-league mute and digest, on top of the
 * per-category toggles above. */
export type NotificationLeagueMode = "all" | "critical" | "mute";
export type NotificationDeliveryMode = "instant" | "digest";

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

export type NotificationPrefsPatch = Partial<Omit<NotificationPrefs, "league_overrides" | "category_modes">> & {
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

/** Referral program (modules.referrals, GET /v1/referrals/my-code) — a
 * complete, already-built invite-code/reward system that until now was only
 * ever wired into the legacy Streamlit app. `comp_until` is an ISO
 * timestamp (or null, never earned a comp month yet); `connected_count` is
 * every distinct leaguemate who has connected Sleeper through this user's
 * link, not merely clicked it. */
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

/** GDPR/CCPA self-service data export — GET /v1/me/export. Every Supabase
 * table row this account owns, as one JSON document; `tables` is left
 * loosely typed since its shape mirrors whatever each table actually
 * stores (see services/mobile_api_service.py's _EXPORTABLE_USER_TABLES). */
export interface ExportMyDataResponse {
  ok: boolean;
  generated_at: string;
  user: { id: string; email: string };
  tables: Record<string, unknown>;
}

// College Scouting (Revision 20) — the shared, crowdsourced college prospect
// catalog (modules/college_scouting.py / GET /v1/scouting/prospects). Every
// signed-in user grades the same prospect pool; the pooled aggregate (never
// any single grade) is what can influence draft-class strength. Types mirror
// mobile/src/lib/api.ts's CollegeProspect/CollegeProspectsResponse exactly —
// same shared backend, same shape, no new fields invented here.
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
  ok: boolean;
  prospects: CollegeProspect[];
  // False when the real Supabase catalog isn't configured/migrated/
  // reachable yet. There is no fabricated-data fallback — `prospects` is
  // simply empty in that case (modules.college_scouting's "NO FABRICATED
  // DATA" policy), and the page's own empty state covers it.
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
// MIN_ROUND_PROJECTION/MAX_ROUND_PROJECTION exactly (same constants
// mobile/src/lib/api.ts exports) — the server is the real source of truth
// (422s outside this range), these just keep the grading UI's picker
// options in sync without a round trip.
export const MIN_GRADE = 1;
export const MAX_GRADE = 5;
export const MIN_ROUND_PROJECTION = 1;
export const MAX_ROUND_PROJECTION = 7;

// Live Draft (Revision 21) — the last page on the original migration punch
// list. Unlike every earlier revision, there is no mobile reference
// screen to port: Live Draft only ever existed in Streamlit
// (modules/live_draft_ui.py's render_live_draft_page), a read-only Sleeper
// draft-room mirror that polls every LIVE_DRAFT_POLL_INTERVAL_SECONDS
// (12s). GET .../live-draft and GET .../live-draft/{draft_id} are brand
// new backend endpoints (services/mobile_api_service.py) wrapping
// modules/live_draft.py's discover_live_drafts/build_live_draft_state
// verbatim — no new scoring/ranking logic duplicated in this client.
export interface LiveDraftSummary {
  draft_id: string;
  season: string;
  status: "drafting" | "paused" | "pre_draft" | "complete" | string;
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
  // Score-breakdown components the classic Streamlit page's "Score
  // breakdown" expander reads (base_value + these five sum into
  // league_adjusted_draft_score) — ported here so Live Draft no longer
  // needs to link out to that page for the detail (coridian_: "another
  // redirect to the classic website to view the full live draft").
  format_adjustment: number | null;
  scarcity_score: number | null;
  roster_fit_score: number | null;
  age_strategy_adjustment: number | null;
  availability_adjustment: number | null;
  league_adjusted_draft_score: number | null;
  overall_rating: number | null;
  // Always 0 straight off this endpoint — there's no server session to
  // diff against a previous poll. The client computes the real delta
  // itself from two consecutive polls (see lib/liveDraftPresentation.ts).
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
  status: "drafting" | "paused" | "pre_draft" | "complete" | string;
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
  league_settings: {
    qb_format: string;
    scoring_format: string;
    league_format: string;
  };
  recommendations: LiveDraftRecommendation[];
  pick_rows: LiveDraftPickRow[];
  rankings: LiveDraftRankingRow[];
  team_rankings: LiveDraftTeamRow[];
}

/** The hypothetical mid-draft Trade Evaluator's own pair of endpoints —
 * split from LiveDraftStateResponse above because it needs a different
 * shape (a labeled not-yet-made pick slot to select, then a submitted
 * send/receive package to score), not another poll. Mirrors
 * modules/live_draft_trade_evaluator.py verbatim; see GET/POST
 * .../trade-evaluator's own docstrings in services/mobile_api_service.py
 * for the full reuse chain. */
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

/** One send/receive asset, already shaped like the app's existing
 * `TradeAsset` (lib/api.ts) so TradeAssetRow/ExchangeSide render it with no
 * second adapter — season/round come back as strings here (unlike the
 * evaluator module's own int fields) to match that shape exactly. */
export interface LiveDraftTradeAsset {
  asset_type: "player" | "pick";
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
  reason: "" | "stale_picks" | "assets_not_found" | "no_player_data";
  stale_pick_keys: string[];
  send_assets?: LiveDraftTradeAsset[];
  receive_assets?: LiveDraftTradeAsset[];
  send_total?: number;
  receive_total?: number;
  delta?: number;
  verdict?: string;
}

export interface DevicePreferencesResponse {
  ok: boolean;
  ui_density: "guided" | "compact";
  theme_mode: "light" | "dark" | "auto";
  /** False when the account never picked a theme (theme_mode is then the
   * app's "dark" fallback, not a choice). */
  theme_mode_set?: boolean;
  experience_level: "new_to_fantasy" | "beginner" | "advanced" | null;
  experience_goal: "win_now" | "rebuilding" | "exploring" | null;
  last_league: { league_id: string; league_name: string } | null;
}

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
  getMe: () => authorizedRequest<MeResponse>("/v1/me").then(normalizeMe),

  /** Cross-device account preferences (GET /v1/preferences). Read by
   * ExperienceLevelContext for `experience_level`. */
  getDevicePreferences: () => authorizedRequest<DevicePreferencesResponse>("/v1/preferences"),

  /** Display density / theme from the Account page (partial update). */
  updateDevicePreferences: (body: { ui_density?: "guided" | "compact"; theme_mode?: "light" | "dark" | "auto" }) =>
    authorizedRequest<DevicePreferencesResponse>("/v1/preferences", {
      method: "POST",
      jsonBody: body,
    }).then(requireSettingsOk),

  /** Written by the signup onboarding carousel's last step and by the
   * Account page's Explanations setting. Read back through
   * getDevicePreferences by ExperienceLevelContext, which feeds
   * lib/experienceCopy.ts (beginner helper text). Backed by the same
   * user_settings row every other device preference already uses. */
  setExperienceLevel: (level: "new_to_fantasy" | "beginner" | "advanced") =>
    authorizedRequest<DevicePreferencesResponse>("/v1/preferences", {
      method: "POST",
      jsonBody: { experience_level: level },
    }).then(requireSettingsOk),

  // Stripe web billing runs on Supabase Edge Functions (lib/billingClient.ts;
  // rollback to the deprecated FastAPI routes via NEXT_PUBLIC_BILLING_BACKEND=fastapi).
  getBillingPlans: () => authorizedBillingRequest<BillingPlansResponse>("billing-plans"),

  startBillingCheckout: (
    tier: BillingPlan["tier"],
    interval: BillingPlan["interval"],
    returnTo?: string,
    uiMode?: "hosted" | "embedded",
  ) =>
    authorizedBillingRequest<BillingCheckoutResponse>("create-checkout-session", {
      method: "POST",
      jsonBody: {
        tier,
        interval,
        ...(returnTo ? { return_to: returnTo } : {}),
        ...(uiMode ? { ui_mode: uiMode } : {}),
      },
    }),

  openBillingPortal: () =>
    authorizedBillingRequest<BillingPortalResponse>("billing-portal-session", { method: "POST" }),

  /** A read: it saves nothing and credits nobody (an invite is redeemed by `redeemReferral`). */
  lookupSleeperLeagues: (username: string) =>
    authorizedRequest<SleeperLeaguesResponse>(`/v1/sleeper/leagues?username=${encodeURIComponent(username)}`),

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
    authorizedRequest<SaveLeagueResponse>("/v1/leagues/save", {
      method: "POST",
      jsonBody: {
        league_id: input.leagueId,
        sleeper_username: input.sleeperUsername ?? "",
        league_name: input.leagueName ?? "",
        make_default: input.makeDefault ?? false,
        roster_id: input.rosterId ?? "",
        ...(input.replaceLeagueId ? { replace_league_id: input.replaceLeagueId } : {}),
        ...(input.settingsAnswers ? { settings_answers: input.settingsAnswers } : {}),
      },
    }),

  previewImportedLeague: (platform: "fleaflicker" | "mfl", leagueId: string, season: number | null) =>
    authorizedRequest<EspnLeaguePreviewResponse>("/v1/import/preview", {
      method: "POST",
      jsonBody: { platform, league_id: leagueId, season },
    }),

  getYahooStatus: () => authorizedRequest<YahooStatusResponse>("/v1/yahoo/status"),

  /** Yahoo's authorize URL for the signed-in user (signed state). "web" returns to /connect-league, "app" to the fantasygmlab:// deep link. */
  startYahooOAuth: (returnTo: "web" | "app" = "web") =>
    authorizedRequest<YahooOAuthStartResponse>("/v1/yahoo/oauth/start", { method: "POST", jsonBody: { return_to: returnTo } }),

  disconnectYahoo: () => authorizedRequest<YahooStatusResponse>("/v1/yahoo/disconnect", { method: "POST" }),

  listYahooLeagues: () => authorizedRequest<YahooLeaguesResponse>("/v1/yahoo/leagues"),

  previewYahooLeague: (leagueKey: string) =>
    authorizedRequest<EspnLeaguePreviewResponse>("/v1/yahoo/leagues/preview", { method: "POST", jsonBody: { league_key: leagueKey } }),

  getEspnCredentialStatus: () => authorizedRequest<EspnCredentialsResponse>("/v1/espn/credentials"),

  /** Saves the ESPN login. With leagueId + season the server first proves it by loading that league and saves nothing if ESPN refuses it. */
  saveEspnCredentials: (input: { espnS2: string; swid: string; leagueId?: string; season?: number }) =>
    authorizedRequest<EspnCredentialsResponse>("/v1/espn/credentials", {
      method: "POST",
      jsonBody: { espn_s2: input.espnS2, swid: input.swid, league_id: input.leagueId ?? "", season: input.season ?? 0 },
    }),

  deleteEspnCredentials: () => authorizedRequest<EspnCredentialsResponse>("/v1/espn/credentials", { method: "DELETE" }),

  previewEspnLeague: (leagueId: string, season: number | null) =>
    authorizedRequest<EspnLeaguePreviewResponse>("/v1/espn/leagues/preview", {
      method: "POST",
      jsonBody: { league_id: leagueId, season },
    }),

  // coridian_, 2026-10-19: "need a way once signed in to add more leauges
  // or remove leauges" — a saved_leagues row can exist without the user
  // ever running Sleeper import here (Streamlit's automatic context
  // persist writes one for any league merely viewed there), so this has
  // to work regardless of how the league got saved.
  removeSavedLeague: (leagueId: string) =>
    authorizedRequest<{ ok: boolean; reason: string }>(`/v1/leagues/${encodeURIComponent(leagueId)}/save`, {
      method: "DELETE",
    }),

  // Archive hides a saved league from Today, lists and the switcher (history kept; the provider account is never touched).
  // Both are idempotent. 409 "archive not ready" until the database column exists.
  archiveSavedLeague: (leagueId: string) =>
    authorizedRequest<{ ok: boolean; reason: string; archived?: boolean; changed?: boolean }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/archive`,
      { method: "POST" },
    ),

  restoreSavedLeague: (leagueId: string) =>
    authorizedRequest<{ ok: boolean; reason: string; archived?: boolean; changed?: boolean }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/restore`,
      { method: "POST" },
    ),

  linkSleeperUsername: (sleeperUsername: string) =>
    authorizedRequest<{ ok: boolean; sleeper_username?: string; reason?: string }>("/v1/me/link-sleeper", {
      method: "POST",
      jsonBody: { sleeper_username: sleeperUsername },
    }),

  getMyRoster: (leagueId: string, signal?: AbortSignal) =>
    authorizedRequest<MyRosterResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/my-roster`, { signal }),

  // Raw Sleeper league payload — used only for league.settings.type (0 =
  // redraft, 1 = keeper, 2 = dynasty), to seed ValuationLensContext's
  // per-league default with the league's real structural format instead of
  // always assuming Dynasty (coridian_, 2026-10-17: "it should always
  // check to see if the league is a dynasty or not... if it's redraft, it
  // should not automatically input that as dynasty"). Mirrors
  // modules.league_value_settings.detect_league_value_settings_from_payload's
  // exact same mapping.
  getLeague: (leagueId: string) =>
    authorizedRequest<{
      ok: boolean;
      league: { settings?: { type?: number } };
      /** The server's one league-format decision (redraft -> "Non-Dynasty"). */
      default_lens?: string;
    }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}`,
    ),

  getLeagueWarmupStatus: (leagueId: string) =>
    authorizedRequest<LeagueWarmupStatus>(`/v1/leagues/${encodeURIComponent(leagueId)}/warmup-status`),

  // `deferTradeIdeas` is the progressive first call: same payload minus the
  // (expensive) Top Trade Opportunity tile. Follow it with the plain call.
  getDashboard: (leagueId: string, lens: string, options?: { deferTradeIdeas?: boolean }) =>
    authorizedRequest<DashboardResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/dashboard?lens=${encodeURIComponent(lens)}${
        options?.deferTradeIdeas ? "&defer_trade_ideas=true" : ""
      }`,
    ),

  // "Guess the Player" Dashboard mini-game (coridian_, 2026-10-19) —
  // league-independent, one shared daily pick for every signed-in user.
  getGuessThePlayer: () => authorizedRequest<GuessThePlayerResponse>("/v1/guess-the-player"),
  answerGuessThePlayer: (pickId: string, playerId: string) =>
    authorizedRequest<GuessThePlayerAnswerResponse>("/v1/guess-the-player/answer", {
      method: "POST",
      jsonBody: { pick_id: pickId, player_id: playerId },
    }),

  // "Who is who?" name-match mini-game (coridian_, 2026-10-19) — a second,
  // distinct daily mini-game alongside Guess the Player above, with its
  // own daily pick and its own streak.
  getGuessThePlayerNameMatch: () =>
    authorizedRequest<GuessThePlayerNameMatchResponse>("/v1/guess-the-player/name-match"),
  answerGuessThePlayerNameMatch: (pickId: string, famousSlot: string) =>
    authorizedRequest<GuessThePlayerNameMatchAnswerResponse>("/v1/guess-the-player/name-match/answer", {
      method: "POST",
      jsonBody: { pick_id: pickId, famous_slot: famousSlot },
    }),

  // League-scoped leaderboard across both Guess the Player mini-games'
  // real streaks (feature-brainstorm audit, 2026-10-19) — unlike the two
  // calls above, this one IS league-scoped: it ranks the other FantasyDesk
  // accounts that have this same league saved.
  getGuessThePlayerLeaderboard: (leagueId: string) =>
    authorizedRequest<GuessThePlayerLeaderboardResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/guess-the-player/leaderboard`,
    ),

  getMyTeam: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<MyTeamResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/my-team?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  getGuillotine: (leagueId: string, lens: string) =>
    authorizedRequest<GuillotineResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/guillotine?lens=${encodeURIComponent(lens)}`,
    ),

  /** The league settings check. A 404 or a body without rows (an older server) answers null: show nothing. Other failures throw. */
  getLeagueSettingsCheck: async (leagueId: string): Promise<SettingsCheck | null> => {
    try {
      return usableCheck(await authorizedRequest<unknown>(`/v1/leagues/${encodeURIComponent(leagueId)}/settings-check`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },

  /** Saves answers (a null clears one) or "not now" (`later`), and answers the fresh check. */
  saveLeagueSettingsCheck: async (leagueId: string, input: { answers: Record<string, SettingValue | null>; later?: boolean }): Promise<SettingsCheck | null> =>
    usableCheck(
      await authorizedRequest<unknown>(`/v1/leagues/${encodeURIComponent(leagueId)}/settings-check`, {
        method: "POST",
        jsonBody: { answers: input.answers, later: input.later === true },
      }),
    ),

  setLeagueType: (leagueId: string, leagueType: "guillotine" | "standard" | "auto") =>
    authorizedRequest<{ ok: boolean; league_type: string | null }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/league-type`,
      { method: "POST", jsonBody: { league_type: leagueType } },
    ),

  getKeepers: (leagueId: string, lens: string) =>
    authorizedRequest<KeepersResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/keepers?lens=${encodeURIComponent(lens)}`,
    ),

  setKeeperRoundPenalty: (leagueId: string, roundPenalty: number) =>
    authorizedRequest<{ ok: boolean; round_penalty: number }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/keeper-settings`,
      { method: "POST", jsonBody: { round_penalty: roundPenalty } },
    ),

  getMyTeamNeeds: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<MyTeamNeedsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/my-team-needs?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  getTeamRankings: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<LeagueTeamRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/team-rankings?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  getManagerTendencies: (leagueId: string) =>
    authorizedRequest<ManagerTendenciesSummaryResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/managers/tendencies`,
    ),
  getManagerTendencyDetail: (leagueId: string, rosterId: string | number) =>
    authorizedRequest<ManagerTendenciesDetailResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/managers/${encodeURIComponent(String(rosterId))}/tendencies`,
    ),

  getTeamSheet: (leagueId: string, rosterId: string | number) =>
    authorizedRequest<TeamSheetResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(String(rosterId))}/sheet`,
    ),

  getTeamProfile: (leagueId: string, rosterId: string | number) =>
    authorizedRequest<OpponentProfileResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(String(rosterId))}/profile`,
    ),

  getLeaguePlayoffOdds: (leagueId: string, lens: string) =>
    authorizedRequest<PlayoffOddsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/playoff-odds?lens=${encodeURIComponent(lens)}`,
    ),

  getCommissionerIntegrity: (leagueId: string, draftOrder: DraftOrderRule = "unknown") =>
    authorizedRequest<CommissionerIntegrityResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/integrity?draft_order=${encodeURIComponent(draftOrder)}`,
    ).then(normalizeCommissionerIntegrity),

  // Lineup check: every team's set lineup vs best lineup this week (Pro).
  getCommissionerLineups: (leagueId: string, lens: string) =>
    authorizedRequest<CommissionerLineupsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/lineups?lens=${encodeURIComponent(lens)}`,
    ).then(normalizeCommissionerLineups),

  // The caller's saved draft-order rule (stored per user + league beside Team Situation).
  getDraftOrderRule: (leagueId: string) =>
    authorizedRequest<DraftOrderRuleResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/draft-order`),
  setDraftOrderRule: (leagueId: string, draftOrder: DraftOrderRule) =>
    authorizedRequest<DraftOrderRuleResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/draft-order`, {
      method: "POST",
      jsonBody: { draft_order: draftOrder },
    }),

  // Trade veto calculator: a POST that grades a proposed trade on demand (not cacheable).
  postCommissionerVetoCheck: (leagueId: string, body: VetoCheckRequest) =>
    authorizedRequest<VetoCheckResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/commissioner/veto-check`, {
      method: "POST",
      jsonBody: body,
    }),

  getGamesSeasonSim: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<GamesSeasonSimResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/games/season-sim?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),
  postGamesWhatIf: (leagueId: string, body: { add: string[]; drop: string[] }, lens: string) =>
    authorizedRequest<GamesWhatIfResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/games/season-sim/what-if?lens=${encodeURIComponent(lens)}`,
      { method: "POST", jsonBody: body },
    ),
  postTradeOddsEffect: (leagueId: string, packages: TradeOddsPackageRequest[], lens: string) =>
    authorizedRequest<TradeOddsEffectResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/trade-odds-effect`, {
      method: "POST",
      jsonBody: { packages, lens },
    }),
  getGamesPickem: (leagueId: string, week?: number, signal?: AbortSignal) =>
    authorizedRequest<GamesPickemResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/games/pickem${week ? `?week=${week}` : ""}`,
      { signal },
    ),
  postGamesPick: (leagueId: string, body: { week: number; matchup_id: string; roster_id: string }) =>
    authorizedRequest<GamesPickResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/games/pickem/pick`, {
      method: "POST",
      jsonBody: body,
    }),

  // strategy/lens default to the same "retool"/"Dynasty" GET .../trade-hub
  // itself defaults to. `ad_unlocks` is a mobile-only reward mechanic (see
  // that endpoint's docstring) — web always passes 0.
  // 3-team trade ideas (Pro; Free gets a locked count). A GET, so a busy (503)
  // answer is retried with the server's hint like every other read.
  getMultiTeamTradeIdeas: (leagueId: string, lens: string) =>
    authorizedRequest<MultiTeamIdeasResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-ideas/multi?lens=${encodeURIComponent(lens)}`,
    ),

  getTradeHub: (leagueId: string, strategy: string = "retool", lens: string) =>
    authorizedRequest<TradeHubResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-hub?strategy=${encodeURIComponent(strategy)}&lens=${encodeURIComponent(lens)}&ad_unlocks=0`,
    ),

  getAllTrades: (
    leagueId: string,
    options: { strategy?: string; lens: string; cursor?: number; pageSize?: number; shownCount?: number; adUnlocks?: number },
  ) => {
    const params = new URLSearchParams({
      strategy: options.strategy ?? "retool",
      lens: options.lens,
      cursor: String(options.cursor ?? 0),
      page_size: String(options.pageSize ?? 3),
      shown_count: String(options.shownCount ?? 0),
      ad_unlocks: String(options.adUnlocks ?? 0),
    });
    return authorizedRequest<AllTradesResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/all-trades?${params.toString()}`);
  },

  // Branded 1080x1350 PNG for one Trade Hub idea, drawn by web-next itself
  // (app/share-card/trade, lib/shareCard) from the app's own design tokens.
  // ShareTradeButton (TradeIdeaCard.tsx) attaches it to the native Web
  // Share sheet. That route re-derives the idea from the caller's own
  // GET .../trade-hub by recommendation_id rather than trusting a
  // client-posted payload. Same-origin, so no API base URL.
  getTradeHubIdeaShareCardBlob: (
    leagueId: string,
    recommendationId: string,
    strategy: string = "retool",
    lens: string,
  ) =>
    authorizedBinaryRequest(
      `/share-card/trade?leagueId=${encodeURIComponent(leagueId)}&rec=${encodeURIComponent(recommendationId)}&strategy=${encodeURIComponent(strategy)}&lens=${encodeURIComponent(lens)}`,
      "",
    ),

  // Branded 1080x1350 player card PNG (app/share-card/player) for the
  // Player Profile page's Share button, built from the same
  // GET .../rankings row that page renders.
  getPlayerShareCardBlob: (leagueId: string, playerId: string, lens: string) =>
    authorizedBinaryRequest(
      `/share-card/player?leagueId=${encodeURIComponent(leagueId)}&playerId=${encodeURIComponent(playerId)}&lens=${encodeURIComponent(lens)}`,
      "",
    ),

  /** "Build an offer": 2-3 built packages to get a player off another team. Pro. */
  getTradeTargetOffers: (leagueId: string, playerId: string, strategy: string = "retool", lens: string) =>
    authorizedRequest<TradeTargetResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-target?player_id=${encodeURIComponent(playerId)}&strategy=${encodeURIComponent(strategy)}&lens=${encodeURIComponent(lens)}`,
    ),

  // "Select these specific players, find who'd want them" — same engine/
  // Trust enforcement/card shape as getTradeHub, restricted to playerIds.
  // An empty playerIds list is a legitimate call (the endpoint itself
  // returns `reason: "no_players_selected"` rather than erroring), but the
  // UI never actually calls this with an empty selection — see
  // TradeFinderContent's disabled-button gate.
  //
  // Draft picks: `pickIds` are the caller's own DraftPickAsset.pick_id
  // values (GET .../draft-picks) to offer — a picks-only selection is a
  // valid search. `returnPicks` keeps only packages that bring a partner
  // pick back. The server resolves both against picks the team really owns.
  getTradeFinderIdeas: (
    leagueId: string,
    playerIds: string[],
    strategy: string = "retool",
    lens: string,
    options: { pickIds?: string[]; returnPicks?: boolean; returnPlayers?: boolean } = {},
  ) =>
    authorizedRequest<TradeFinderResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-finder?player_ids=${encodeURIComponent(playerIds.join(","))}&strategy=${encodeURIComponent(strategy)}&lens=${encodeURIComponent(lens)}${options.pickIds && options.pickIds.length > 0 ? `&pick_ids=${encodeURIComponent(options.pickIds.join(","))}` : ""}${options.returnPicks ? "&return_picks=true" : ""}${options.returnPlayers ? "&return_players=true" : ""}`,
    ),

  getLeagueWaivers: (leagueId: string, lens: string, limit: number = WAIVERS_PAGE_LIMIT, signal?: AbortSignal) =>
    authorizedRequest<WaiversResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/waivers?lens=${encodeURIComponent(lens)}&limit=${limit}`,
      { signal },
    ),

  getLeagueMatchup: (leagueId: string, lens: string, options?: { fresh?: boolean }) =>
    authorizedRequest<MatchupResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/matchup?lens=${encodeURIComponent(lens)}`,
      { fresh: options?.fresh },
    ),

  postMatchupWhatIf: (
    leagueId: string,
    body: { lineup: MatchupWhatIfSlot[]; edit_index?: number | null; lens: string },
  ) =>
    authorizedRequest<MatchupWhatIfResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/matchup/what-if`,
      { method: "POST", jsonBody: body },
    ),

  getLeagueAlerts: (leagueId: string, limit: number = 12) =>
    authorizedRequest<AlertsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/alerts?limit=${limit}`,
    ),

  markAlertRead: (leagueId: string, alertKey: string) =>
    authorizedRequest<{ ok: boolean }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/alerts/read`,
      { method: "POST", jsonBody: { alert_key: alertKey } },
    ),

  // Cross-league "Portfolio" — one row per saved league, Premium-gated
  // (see PortfolioResponse's own docstring). No leagueId param: this spans
  // every saved league at once, unlike every other call above.
  getPortfolio: (lens: string = "Dynasty") =>
    authorizedRequest<PortfolioResponse>(`/v1/portfolio?lens=${encodeURIComponent(lens)}`),

  // Progressive Portfolio: the cheap index first, then one request per saved
  // league (fired concurrently) so each card paints as soon as its own
  // summary is ready instead of after the slowest league's.
  getPortfolioIndex: (lens: string = "Dynasty", signal?: AbortSignal) =>
    authorizedRequest<PortfolioIndexResponse>(`/v1/portfolio/leagues?lens=${encodeURIComponent(lens)}&include_archived=1`, { signal }),

  // The Desk reads the phone app's Moves and Games pages are built on (types in lib/deskTypes.ts, identical to the app's).
  // An older server answers 404 for any of them; lib/deskStore.ts and the pages treat that as "not there", never an error.
  getDeskMoves: (signal?: AbortSignal) => authorizedRequest<DeskMoves>("/v1/desk/moves", { signal }),
  postDeskMoveDone: (moveId: string, done: boolean) =>
    authorizedRequest<{ ok: boolean; done?: Record<string, number> }>("/v1/desk/moves/done", { method: "POST", jsonBody: { move_id: moveId, done }, idempotent: true }),
  getDeskLive: (signal?: AbortSignal) => authorizedRequest<DeskLive>("/v1/desk/live", { signal }),
  getLeaguesGlance: (signal?: AbortSignal) => authorizedRequest<DeskGlance>("/v1/leagues-glance", { signal }),
  getGameKeyPlayers: (gameId: string, signal?: AbortSignal) =>
    authorizedRequest<GameKeyPlayers>(`/v1/nfl/games/${encodeURIComponent(gameId)}/key-players`, { signal }),

  getPortfolioExposure: (lens: string = "Dynasty", signal?: AbortSignal) =>
    authorizedRequest<PortfolioExposureResponse>(`/v1/portfolio/exposure?lens=${encodeURIComponent(lens)}`, { signal }),

  // `deferSignals` asks for the headline-first row (no trade-idea search); the
  // server answers complete anyway when the full row is already cached.
  getPortfolioLeague: (leagueId: string, lens: string, signal?: AbortSignal, deferSignals = false) =>
    authorizedRequest<PortfolioLeagueResponse>(
      `/v1/portfolio/leagues/${encodeURIComponent(leagueId)}?lens=${encodeURIComponent(lens)}${deferSignals ? "&signals=defer" : ""}`,
      { signal },
    ),

  getGmPlan: (leagueId: string, lens: string) =>
    authorizedRequest<GmPlanResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-plan?lens=${encodeURIComponent(lens)}`,
    ),

  // General, non-roster-scoped NFL news (Revision 10) — same GET /v1/news
  // mobile's NewsScreen reads, and league-independent like getPortfolio
  // above: no leagueId param.
  getNews: (limit: number = 30) =>
    authorizedRequest<NewsResponse>(`/v1/news?limit=${limit}`),

  // Real NFL depth chart at the player's slot, and per-season injury stints / games missed (quick view sections).
  getPlayerDepthChart: (playerId: string) =>
    authorizedRequest<import("@/lib/playerDepthInjury").DepthChartData>(`/v1/players/${encodeURIComponent(playerId)}/depth-chart`),
  getPlayerInjuryHistory: (playerId: string) =>
    authorizedRequest<import("@/lib/playerDepthInjury").InjuryRecordData>(`/v1/players/${encodeURIComponent(playerId)}/injury-history`),

  // Recent news for one player (quick view's Latest news + injury headline).
  getPlayerNews: (
    playerId: string,
    limit: number = 3,
    options: { offset?: number; groupDuplicates?: boolean } = {},
  ) => {
    const query = new URLSearchParams({ limit: String(limit) });
    if (options.offset) query.set("offset", String(options.offset));
    if (options.groupDuplicates) query.set("group_duplicates", "true");
    return authorizedRequest<PlayerNewsResponse>(`/v1/players/${encodeURIComponent(playerId)}/news?${query.toString()}`);
  },

  // League-adjusted player rankings — Watchlist (Revision 11) joins this
  // against getGmTargets' bare preference rows for name/position/team/rank/
  // injury, the same client-side join mobile's GmTargetsScreen.tsx does.
  getLeagueIdpValues: (leagueId: string, options: { includeBelow?: boolean } = {}) =>
    authorizedRequest<LeagueIdpValuesResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/idp/values${options.includeBelow ? "?include_below=true" : ""}`,
    ),
  getLeagueRankings: (leagueId: string, lens: string, limit: number = 300) =>
    authorizedRequest<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/rankings?lens=${encodeURIComponent(lens)}&limit=${limit}`,
    ).then(normalizeLeagueRankings),

  // Name search over the FULL valued pool (not the top-300 /rankings window), so a
  // low-value rookie/backup (e.g. a ~rank-650 QB) is still findable. Same row shape
  // as getLeagueRankings.
  // `availableOnly` drops anyone rostered in this league (the Waivers search).
  searchLeaguePlayers: (leagueId: string, query: string, lens: string, limit: number = 25, availableOnly: boolean = false) =>
    authorizedRequest<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/players/search?q=${encodeURIComponent(query)}&lens=${encodeURIComponent(lens)}&limit=${limit}${availableOnly ? "&available_only=true" : ""}`,
    ).then(normalizeLeagueRankings),

  // Exact id lookup over the same full pool (max 25 ids, request order, unknown
  // ids omitted). For ids that arrive via URL/share links, which may be ranked
  // below the getLeagueRankings window. Same row shape as searchLeaguePlayers.
  getLeaguePlayersByIds: (leagueId: string, ids: string[], lens: string) =>
    authorizedRequest<LeagueRankingsResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/players/search?ids=${encodeURIComponent(ids.join(","))}&lens=${encodeURIComponent(lens)}`,
    ).then(normalizeLeagueRankings),

  // Watchlist (Revision 11) — the GM_TOOLS watchlist. Reads/writes the
  // exact same durable table (modules/gm_targets.py) and endpoints mobile's
  // GmTargetsScreen.tsx already calls; no new backend logic for this page.
  getGmTargets: (leagueId: string) =>
    authorizedRequest<GmTargetsResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets`),
  // Team Situation (Revision 19) is the one other caller of this add path —
  // protecting a player not yet watched adds it first (source_surface
  // "team_stance"), same as mobile's TeamStanceScreen.tsx. Watchlist' own
  // page still has no in-page add flow (see GmTargetsContent's docstring).
  addGmTarget: (leagueId: string, playerId: string, sourceSurface = "gm_targets") =>
    authorizedRequest<GmTargetMutationResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets`, {
      method: "POST",
      jsonBody: { player_id: playerId, source_surface: sourceSurface },
    }),
  removeGmTarget: (leagueId: string, playerId: string) =>
    authorizedRequest<GmTargetMutationResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets/${encodeURIComponent(playerId)}`,
      { method: "DELETE" },
    ),
  setGmTargetUntouchable: (leagueId: string, playerId: string, untouchable: boolean) =>
    authorizedRequest<GmTargetMutationResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/gm-targets/${encodeURIComponent(playerId)}/untouchable`,
      { method: "PATCH", jsonBody: { untouchable } },
    ),
  // Team Situation (Revision 19) — GET/POST .../team-stance, the same
  // endpoints mobile's GmStanceContext/TeamStanceScreen already call.
  getTeamStance: (leagueId: string) =>
    authorizedRequest<TeamStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/team-stance`),
  setTeamStance: (leagueId: string, stance: TeamStance) =>
    authorizedRequest<TeamStanceResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/team-stance`, {
      method: "POST",
      jsonBody: { stance },
    }),
  // Dashboard direction check-in (modules/direction_checkin.py): whether to ask
  // if the declared Team Situation still fits, and the record of the answer.
  getDirectionCheckin: (leagueId: string) =>
    authorizedRequest<DirectionCheckinResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/direction-checkin`),
  answerDirectionCheckin: (leagueId: string, momentKey: string, action: DirectionCheckinAction) =>
    authorizedRequest<DirectionCheckinResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/direction-checkin`, {
      method: "POST",
      jsonBody: { moment_key: momentKey, action },
    }),

  // Player Compare (Revision 12) — league-independent, same endpoint mobile's
  // PlayerCompareScreen calls twice (once per side) via getPlayerQuickView.
  getPlayerQuickView: (playerId: string, leagueId?: string | null) =>
    authorizedRequest<QuickViewResponse>(`/v1/players/${encodeURIComponent(playerId)}/quick-view${leagueId ? `?league_id=${encodeURIComponent(leagueId)}` : ""}`),

  // Percentile Explorer: distribution + nearby real players behind one stat tile.
  getPercentileExplorer: (playerId: string, stat: string, pool: "position" | "all", full = false) =>
    authorizedRequest<PercentileExplorerResponse>(
      `/v1/players/${encodeURIComponent(playerId)}/percentile-explorer?stat=${encodeURIComponent(stat)}&pool=${pool}${full ? "&full=true" : ""}`,
    ),

  // Shared PlayerQuickView modal (Revision 22) — the same verified-badges
  // endpoint mobile's PlayerDetailScreen already calls
  // (getPlayerAwards -> GET .../awards). League-independent, same pattern
  // as getPlayerQuickView above.
  getPlayerAwards: (playerId: string) =>
    authorizedRequest<PlayerAwardsResponse>(`/v1/players/${encodeURIComponent(playerId)}/awards`),

  // Player Compare's "Points By Week" dual chart (Revision 14) — same
  // endpoint mobile's Player Detail chart calls (mobile/src/lib/api.ts's
  // getPlayerWeeklyStats), fetched twice (once per side) the same way
  // getPlayerQuickView above already is. Omitting `season` lets the backend
  // default to the current season (sleeper.default_player_stats_season()),
  // the only season Player Compare's dual chart renders for now.
  getPlayerWeeklyStats: (playerId: string, season?: number) =>
    authorizedRequest<WeeklyStatsResponse>(
      `/v1/players/${encodeURIComponent(playerId)}/weekly-stats${season ? `?season=${season}` : ""}`,
    ),

  // Player Profile's Career tab (the "PQV parity gap" — PlayerQuickView.tsx's
  // own header doc comment flags mobile's PlayerDetailScreen tabs as never
  // ported). Same verified multi-season endpoint mobile's PlayerDetailScreen
  // already calls (getPlayerCareer -> GET .../career), league-independent,
  // same pattern as getPlayerAwards above.
  getPlayerRatingHistory: (playerId: string, days: number = 90) =>
    authorizedRequest<RatingHistoryResponse>(
      `/v1/players/${encodeURIComponent(playerId)}/rating-history?days=${days}`,
    ),
  getPlayerValueSignals: () => authorizedRequest<ValueSignalsResponse>(`/v1/players/value-signals`),

  getPlayerCareer: (playerId: string) =>
    authorizedRequest<CareerResponse>(`/v1/players/${encodeURIComponent(playerId)}/career`),

  // Player Profile's Schedule tab — same endpoint mobile's
  // PlayerDetailScreen already calls (getPlayerSchedule -> GET
  // .../schedule). With a league the projections are in that league's scoring; without one they are PPR.
  getPlayerSchedule: (playerId: string, leagueId?: string | null) =>
    authorizedRequest<ScheduleResponse>(`/v1/players/${encodeURIComponent(playerId)}/schedule${leagueId ? `?league_id=${encodeURIComponent(leagueId)}` : ""}`),

  // League Recaps / History (Revision 13) — Recaps tab shares mobile's
  // RecapScreen endpoint exactly (see RecapResponse's docstring); History
  // is a new thin wrapper (GET .../history) over the same
  // modules.league_history / modules.transaction_grades the web app's
  // Streamlit History tab already used.
  getLeagueRecap: (leagueId: string, week?: number, me = false) => {
    const query = [week ? `week=${week}` : "", me ? "me=true" : ""].filter(Boolean).join("&");
    return authorizedRequest<RecapResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/recap${query ? `?${query}` : ""}`);
  },

  getLeagueRoundup: (leagueId: string, week?: number) =>
    authorizedRequest<RoundupResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/roundup${week ? `?week=${week}` : ""}`,
    ),

  getLeagueHistory: (leagueId: string, seasonLeagueId?: string) =>
    authorizedRequest<HistoryResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/history${
        seasonLeagueId ? `?season_league_id=${encodeURIComponent(seasonLeagueId)}` : ""
      }`,
    ),

  // Storylines tab (Revision 15) — GET .../storylines, the new thin wrapper
  // over modules.league_storylines.build_league_storylines.
  getLeagueStorylines: (leagueId: string) =>
    authorizedRequest<StorylinesResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/storylines`),

  // Draft Center (Revision 14) — same two endpoints mobile's
  // DraftCenterScreen.tsx calls (Overview pane + pick assets); no new
  // backend logic for this page.
  // Season Forecast (Pro one-tap forecast of a real league). UI only calls
  // /v1/sim/forecast; see docs/fantasy-sim-api.md. 404s until SIM_ENABLED is on.
  getSimForecast: (leagueId: string, rosterId?: string) =>
    authorizedRequest<SimForecastResponse>(
      `/v1/sim/forecast?league_id=${encodeURIComponent(leagueId)}${rosterId ? `&roster_id=${encodeURIComponent(rosterId)}` : ""}`,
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
    lobbyCall<SimLobbyEnvelope>(code, "/join", { method: "POST", jsonBody: { ...(seat ? { seat } : { team_name: teamName }), ...(birth ?? {}), age_supported: true } }),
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
  getLeagueDraftOptions: () => authorizedRequest<DraftOptions>("/v1/sim/leagues/draft/options"),
  getLeagueDraft: (id: string, query = "", signal?: AbortSignal) =>
    authorizedRequest<DraftRoom>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft${query ? `?${query}` : ""}`, { signal }),
  pollLeagueDraft: (id: string, since: number, have: number, signal?: AbortSignal) =>
    authorizedRequest<DraftPoll>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/poll?since=${since}&have=${have}`, { signal }),
  leagueDraftPick: (id: string, pid: string, commandId: string) =>
    authorizedRequest<DraftPickAnswer>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/pick`, { method: "POST", jsonBody: { command_id: commandId, pid } }),
  leagueDraftQueue: (id: string, pids: string[]) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/queue`, { method: "POST", jsonBody: { pids } }),
  leagueDraftAuto: (id: string, on: boolean) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/auto`, { method: "POST", jsonBody: { on } }),
  leagueDraftCommand: (id: string, route: string, body?: Record<string, unknown>) =>
    authorizedRequest<DraftEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/draft/${route}`, { method: "POST", jsonBody: body ?? {} }),
  // Usernames (lib/simUsername.ts). getMyUsername is null when the feature is off or the service is down: the popup is then never asked.
  getMyUsername: async (): Promise<UsernameMe | null> => {
    try {
      const out = await authorizedRequest<UsernameMe>("/v1/sim/usernames/me");
      return out && out.ok ? out : null;
    } catch (error) {
      // Nobody is signed in: not "the service is down" (the gate must not remember that as off).
      if (error instanceof ApiError && error.status === 401) return { ok: false, reason: "no_session" };
      return null;
    }
  },
  checkUsername: (name: string) => authorizedRequest<UsernameCheck>(`/v1/sim/usernames/check?name=${encodeURIComponent(name)}`),
  getUsernameSuggestions: () => authorizedRequest<UsernameSuggestions>("/v1/sim/usernames/suggestions"),
  setUsername: (username: string) => authorizedRequest<UsernameMe>("/v1/sim/usernames/me", { method: "POST", jsonBody: { username } }),
  reportUsername: (target: { public_id: string } | { league_id: string; team_id: string }, reason: string) =>
    authorizedRequest<{ ok: boolean; reason: string; message?: string }>("/v1/sim/usernames/report", { method: "POST", jsonBody: { ...target, reason } }),
  joinLeague: (id: string, teamName: string) =>
    authorizedRequest<LeagueJoinResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/join`, { method: "POST", jsonBody: { team_name: teamName } }),
  leaveLeague: (id: string) => authorizedRequest<LeagueEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/leave`, { method: "POST", jsonBody: {} }),
  getLeagueLineup: (id: string) => authorizedRequest<LeagueLineupResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/lineup`),
  getLeagueFreeAgents: (id: string, q: { q?: string; pos?: string; page?: number; pageSize?: number }) => {
    const params = new URLSearchParams();
    if (q.q) params.set("q", q.q);
    if (q.pos) params.set("pos", q.pos);
    params.set("page", String(q.page ?? 1));
    params.set("page_size", String(q.pageSize ?? 25));
    return authorizedRequest<LeagueFreeAgentsResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/free-agents?${params.toString()}`);
  },
  getLeagueTransactions: (id: string) => authorizedRequest<WaiverLog>(`/v1/sim/leagues/${encodeURIComponent(id)}/transactions`),
  sendLeagueCommand: (id: string, body: Record<string, unknown>) =>
    authorizedRequest<LeagueCommandResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/commands`, { method: "POST", jsonBody: body }),
  reportLeagueName: (id: string, teamId: string, reason: string) =>
    authorizedRequest<LeagueEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/report-name`, { method: "POST", jsonBody: { team_id: teamId, reason } }),
  // Quick reactions (modules/sim/league_api.py): a 404 means the feature is off. `reactionId` null takes the reaction back.
  sendLeagueReaction: (id: string, week: number, reactionId: string | null) =>
    authorizedRequest<ReactionsResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/reactions`, { method: "POST", jsonBody: { week, reaction_id: reactionId } }),
  setLeagueReactionsMuted: (muted: boolean) =>
    authorizedRequest<ReactionsResponse>("/v1/sim/leagues/reactions/mute", { method: "POST", jsonBody: { muted } }),
  // Commissioner tools of a friend league (modules/sim/friend_commissioner.py): `route` is lib/simFriendCommissioner.ts commissionerRoute(). Every answer is 200 with `ok` and a `reason`.
  commissionerAction: (id: string, route: string, body?: object) =>
    authorizedRequest<CommissionerResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/commissioner/${route}`, { method: "POST", jsonBody: body ?? {} }),
  // The same tools before the start: the lobby's commissioner block, one tool call (`route` as above; the code stands in for the id) and a person's own team name.
  getLobbyCommissioner: (code: string) => authorizedRequest<LobbyCommissionerResponse>(`${lobbyPath(code)}/commissioner`),
  lobbyCommissionerAction: (code: string, route: string, body?: object) =>
    authorizedRequest<CommissionerResponse>(`${lobbyPath(code)}/commissioner/${route}`, { method: "POST", jsonBody: body ?? {} }),
  setSimLobbyTeamName: (code: string, teamName: string) =>
    authorizedRequest<{ ok: boolean; reason: string; message?: string; team_name?: string }>(`${lobbyPath(code)}/team-name`, { method: "POST", jsonBody: { team_name: teamName } }),
  // Trades between two people in a friend league (modules/sim/friend_trades.py): `route` is lib/simFriendTrades.ts tradeRoute(). Every answer is 200 with `ok` and a `reason`.
  getLeagueTrades: (id: string, partner?: string) =>
    authorizedRequest<TradeCentre>(`/v1/sim/leagues/${encodeURIComponent(id)}/trades${partner ? `?partner=${encodeURIComponent(partner)}` : ""}`),
  tradeAction: (id: string, route: string, body: object) =>
    authorizedRequest<TradeResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/trades/${route}`, { method: "POST", jsonBody: body }),
  // League chat (modules/sim/league_chat.py, lib/simChat.ts): a 404 means the feature is off. Every answer is 200 with `ok` and a `reason`; message text is never logged.
  getLeagueChat: (id: string, q: { before?: number; since?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (q.before) params.set("before", String(q.before));
    if (q.since !== undefined) params.set("since", String(q.since));
    if (q.limit) params.set("limit", String(q.limit));
    const qs = params.toString();
    return authorizedRequest<ChatReadResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat${qs ? `?${qs}` : ""}`);
  },
  sendLeagueChat: (id: string, text: string, commandId: string) =>
    authorizedRequest<ChatSendResponse>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat`, { method: "POST", jsonBody: { text, command_id: commandId } }),
  markLeagueChatRead: (id: string, upTo: number) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/read`, { method: "POST", jsonBody: { up_to: upTo } }),
  chatMessageAction: (id: string, messageId: number, action: "delete" | "report" | "block", reason?: string) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/${messageId}/${action}`, { method: "POST", jsonBody: action === "report" ? { reason } : {} }),
  muteLeagueChat: (id: string, teamId: string, muted: boolean) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/mute`, { method: "POST", jsonBody: { team_id: teamId, muted } }),
  setLeagueChatOff: (id: string, off: boolean) =>
    authorizedRequest<ChatEnvelope>(`/v1/sim/leagues/${encodeURIComponent(id)}/chat/prefs`, { method: "POST", jsonBody: { off } }),
  setAllChatsOff: (off: boolean) => authorizedRequest<ChatEnvelope>("/v1/sim/chat/prefs", { method: "POST", jsonBody: { off } }),
  getChatTerms: () => authorizedRequest<ChatTermsResponse>("/v1/sim/chat/terms"),
  acceptChatTerms: (version: string, birth?: { birth_month: number; birth_year: number } | null) => authorizedRequest<ChatTermsResponse>("/v1/sim/chat/terms/accept", { method: "POST", jsonBody: { version, ...(birth ?? {}) } }),
  getChatBlocks: () => authorizedRequest<ChatBlocksResponse>("/v1/sim/chat/blocks"),
  unblockChat: (blockId: number) => authorizedRequest<ChatEnvelope>(`/v1/sim/chat/blocks/${blockId}/remove`, { method: "POST", jsonBody: {} }),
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
    // A stalled connection ends as "network" after a few seconds, so the page shows its retry instead of loading forever.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), PUBLIC_READ_TIMEOUT_MS);
    try {
      const response = await fetch(`${env.apiBaseUrl}/v1/sim/friend-leagues/preview/${encodeURIComponent(code)}`, { signal: controller.signal });
      return previewAnswer(response.status, await response.json().catch(() => null));
    } catch {
      return { ok: false, reason: "network" };
    } finally {
      clearTimeout(timeoutId);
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
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), PUBLIC_READ_TIMEOUT_MS);
    try {
      const response = await fetch(`${env.apiBaseUrl}/v1/sim/lobbies/preview/${encodeURIComponent(code)}`, { signal: controller.signal });
      return invitePreviewAnswer(response.status, await response.json().catch(() => null));
    } catch {
      return { ok: false, reason: "network" };
    } finally {
      clearTimeout(timeoutId);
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
      : authorizedRequest<SimGameTypes.SimLineupResponse>(`/v1/sim/games/${encodeURIComponent(gameId)}/auto-manage`, { method: "PUT", jsonBody: { on } });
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
    authorizedRequest<{ ok?: boolean; reason?: string; recap?: SimGameTypes.SimWeekRecap | null }>(`${simBase(gameId)}/recap${week ? `?week=${week}` : ""}`),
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

  getLeagueDraftCenter: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<DraftCenterResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/draft-center?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  getLeagueDraftPicks: (leagueId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<DraftPicksResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/draft-picks?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  // Trade Analyzer (Revision 15) — roster-browse identity data, same three
  // endpoints mobile's TradeAnalyzerScreen.tsx calls alongside getMyRoster/
  // getLeagueRankings/getLeagueDraftPicks to build its "which team am I
  // browsing" picker.
  getLeagueUsers: (leagueId: string) =>
    authorizedRequest<LeagueUsersResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/users`),
  getLeagueRosters: (leagueId: string) =>
    authorizedRequest<LeagueRostersResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/rosters`).then(normalizeLeagueRosters),
  getLeagueTeamProfiles: (leagueId: string) =>
    authorizedRequest<LeagueTeamProfilesResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/team-profiles`,
    ).then(normalizeLeagueTeamProfiles),

  // The real accept/decline/counter verdict for a manually-built trade
  // package — same POST .../trade-analyzer mobile's "Analyze Trade" button
  // calls (modules.trade_analyzer_fit + modules.trade_offer_analyzer; no
  // valuation logic duplicated here).
  postTradeAnalyzer: (
    leagueId: string,
    body: {
      sendPlayerIds: string[];
      receivePlayerIds: string[];
      sendPickIds?: string[];
      receivePickIds?: string[];
      strategy?: string;
      lens: string;
      partnerRosterId?: string;
    },
  ) =>
    authorizedRequest<TradeAnalyzerResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-analyzer`,
      {
        method: "POST",
        jsonBody: {
          send_player_ids: body.sendPlayerIds,
          receive_player_ids: body.receivePlayerIds,
          send_pick_ids: body.sendPickIds ?? [],
          receive_pick_ids: body.receivePickIds ?? [],
          strategy: body.strategy ?? "retool",
          lens: body.lens,
          partner_roster_id: body.partnerRosterId ?? "",
        },
      },
    ),

  // 3 to 6 team trade, graded for every team (docs/multi-team-trade-api.md).
  // Not counted against the free weekly limit, so a busy (503) answer is
  // safe to retry even though it is a POST.
  postMultiTeamTradeAnalyzer: (
    leagueId: string,
    body: { transfers: MultiTransfer[]; perspectiveRosterId?: string; lens: string },
  ) =>
    authorizedRequest<MultiTeamTradeResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-analyzer/multi`,
      {
        method: "POST",
        idempotent: true,
        jsonBody: {
          transfers: body.transfers,
          perspective_roster_id: body.perspectiveRosterId ?? "",
          lens: body.lens,
        },
      },
    ),

  // Trade History (Revision 18) — every confirmed ('yes'/'no'/'didnt_send')
  // trade_outcomes row for the signed-in user across ALL their leagues, same
  // GET /v1/trade-outcomes/history mobile's TradeHistoryScreen.tsx calls.
  // League-independent like getPortfolio/getNews above: no leagueId param.
  getTradeOutcomeHistory: (offset = 0) =>
    authorizedRequest<TradeOutcomeHistoryResponse>(`/v1/trade-outcomes/history${offset > 0 ? `?offset=${offset}` : ""}`),
  // Decision Memory: "Your track record" (basic free, advanced Pro) and the
  // decision log write (fails soft server-side before the SQL is applied).
  getTrackRecord: () => authorizedRequest<TrackRecordResponse>("/v1/decisions/track-record"),
  recordDecision: (body: RecordDecisionBody) =>
    authorizedRequest<{ ok: boolean; reason: string }>("/v1/decisions", { method: "POST", jsonBody: body }),
  // POST /v1/leagues/{id}/trade-outcomes: records a shared trade so the
  // "Did this trade happen?" prompt can ask about it ~a day later. Same
  // body as mobile's api.recordTradeShare.
  recordTradeShare: (leagueId: string, body: RecordTradeShareBody) =>
    authorizedRequest<{ ok: boolean; reason: string }>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/trade-outcomes`,
      {
        method: "POST",
        jsonBody: {
          partner_team_name: body.partnerTeamName ?? "",
          send: body.send,
          receive: body.receive,
          value_edge_label: body.valueEdgeLabel ?? "",
          valuation_lens: body.valuationLens ?? "",
          source: body.source ?? "own",
          confidence: body.confidence ?? "",
        },
      },
    ),
  // "Report a bad verdict": one fixed reason, no free text; the server stores
  // it anonymously (modules.verdict_feedback). Same body as mobile's api.postVerdictFeedback.
  postVerdictFeedback: (reason: VerdictFeedbackReason, context: VerdictReportContext) =>
    authorizedRequest<{ ok: boolean; reason: string }>("/v1/feedback/verdict", {
      method: "POST",
      jsonBody: {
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
      },
    }),
  // "Report a problem": stored as the signed-in user's own feedback row (modules.problem_report). Same body as mobile's api.postProblemReport.
  postProblemReport: (body: ReturnType<typeof reportBody>) =>
    authorizedRequest<{ ok: boolean; reason: string }>("/v1/feedback/report", { method: "POST", jsonBody: body }),
  getPendingTradeOutcomes: () =>
    authorizedRequest<PendingTradeOutcomesResponse>("/v1/trade-outcomes/pending"),
  answerTradeOutcome: (outcomeId: string, outcome: TradeOutcomeAnswer) =>
    authorizedRequest<{ ok: boolean; reason: string }>(
      `/v1/trade-outcomes/${encodeURIComponent(outcomeId)}/answer`,
      { method: "POST", jsonBody: { outcome } },
    ),

  // Community Trade Feed (Social/community layer) — same GET
  // /v1/community/trades every signed-in user reads (never scoped to one
  // league or gated on Premium), plus the react/opt-out mutations.
  getCommunityTrades: () =>
    authorizedRequest<CommunityTradesResponse>("/v1/community/trades").then((r) => {
      // "unavailable" = the feed could not be read safely (the opt-out list or the player directory): Try again, never "no trades yet".
      if (r && r.ok === false) throw new ApiError(503, "The feed didn't load. Try again in a moment.", "community_unavailable");
      return normalizeCommunityTrades(r) as unknown as CommunityTradesResponse;
    }),
  reactToCommunityTrade: (outcomeId: string, emoji: string, action: "add" | "remove") =>
    authorizedRequest<{ ok: boolean; reason: string }>(
      `/v1/community/trades/${encodeURIComponent(outcomeId)}/react`,
      { method: "POST", jsonBody: { emoji, action } },
    ),
  getSharedCommunityTrades: (limit = 30) =>
    authorizedRequest<SharedCommunityTradesResponse>(`/v1/community/shared-trades?limit=${limit}`).then(normalizeSharedCommunityTrades),
  reactToSharedCommunityTrade: (tradeId: string, emoji: string, action: "add" | "remove") =>
    authorizedRequest<{ ok: boolean; reason: string }>(
      `/v1/community/shared-trades/${encodeURIComponent(tradeId)}/react`,
      { method: "POST", jsonBody: { emoji, action } },
    ),
  shareCommunityTrade: (body: ShareCommunityTradeBody) =>
    authorizedRequest<{ ok: boolean; available?: boolean; trade?: SharedCommunityTrade }>(
      "/v1/community/shared-trades",
      { method: "POST", jsonBody: body },
    ),
  deleteSharedCommunityTrade: (id: string) =>
    authorizedRequest<{ ok: boolean }>(`/v1/community/shared-trades/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  reportSharedCommunityTrade: (id: string, reason = "") =>
    authorizedRequest<{ ok: boolean }>(`/v1/community/shared-trades/${encodeURIComponent(id)}/report`, {
      method: "POST",
      jsonBody: { reason },
    }),
  getCommunityPreferences: () =>
    authorizedRequest<CommunityPreferencesResponse>("/v1/community/preferences").then(requireSettingsOk),
  updateCommunityPreferences: (optedOut: boolean) =>
    authorizedRequest<CommunityPreferencesResponse>("/v1/community/preferences", {
      method: "POST",
      jsonBody: { opted_out: optedOut },
    }).then(requireSettingsOk),

  // Account page (2026-10-19) — per-category push toggles, same
  // user_settings-backed endpoints mobile's MoreScreen already calls.
  getPushPreferences: () => authorizedRequest<PushPreferencesResponse>("/v1/push/preferences").then(requireSettingsOk),
  updatePushPreference: (category: PushCategory, enabled: boolean) =>
    authorizedRequest<PushPreferencesResponse>("/v1/push/preferences", {
      method: "POST",
      jsonBody: { category, enabled },
    }).then(requireSettingsOk),

  // Browser push (web only; flag-gated server side, see modules/web_push.py).
  getWebPushConfig: () => authorizedRequest<{ enabled: boolean; public_key: string }>("/v1/push/web/config"),
  registerWebPush: (subscription: { endpoint: string; p256dh: string; auth: string }) =>
    authorizedRequest<{ ok: boolean; reason: string }>("/v1/push/web/register", {
      method: "POST",
      jsonBody: { ...subscription, user_agent: typeof navigator === "undefined" ? "" : navigator.userAgent },
    }),
  unregisterWebPush: (endpoint: string) =>
    authorizedRequest<{ ok: boolean; reason: string }>("/v1/push/web/unregister", {
      method: "POST",
      jsonBody: { endpoint },
    }),

  // Notification controls: quiet hours, cap, per-league mute, digest.
  getNotificationPreferences: () =>
    authorizedRequest<NotificationPreferencesResponse>("/v1/notifications/preferences"),
  updateNotificationPreferences: (patch: NotificationPrefsPatch) =>
    authorizedRequest<NotificationPreferencesResponse>("/v1/notifications/preferences", {
      method: "POST",
      jsonBody: { prefs: patch },
    }),

  // Account page (2026-10-19) — the referral program's own invite
  // code/link + reward status (see services/mobile_api_service.py's
  // GET /v1/referrals/my-code).
  getMyReferralCode: () => authorizedRequest<ReferralStatusResponse>("/v1/referrals/my-code"),
  /** Credit the inviter for this account (POST /v1/referrals/redeem). `settled` true: the stored code may be forgotten. */
  redeemReferral: (code: string) =>
    authorizedRequest<{ ok: boolean; status: string; settled: boolean; message: string }>("/v1/referrals/redeem", {
      method: "POST",
      jsonBody: { code },
    }),

  // Account page (2026-10-19) — GDPR/CCPA data export, the same
  // GET /v1/me/export mobile's "Export My Data" row already calls.
  exportMyData: () => authorizedRequest<ExportMyDataResponse>("/v1/me/export"),

  // College Scouting (Revision 20) — league-independent like getPortfolio/
  // getNews/getTradeOutcomeHistory above: the shared prospect pool is the
  // same regardless of which league is selected. Same five /v1/scouting/*
  // endpoints mobile's CollegeProspectsScreen.tsx / ProspectScoutingDetail
  // Screen.tsx already call; no new backend logic for this page.
  getCollegeProspects: (query: CollegeProspectsQuery = {}) => authorizedRequest<CollegeProspectsResponse>(collegeProspectsPath(query)).then(normalizeCollegeProspects),
  /** The prospect detail sheet: CFBD stats, weekly log, recruiting, rookie ADP (advanced metrics are Pro, withheld server-side). */
  getProspectProfile: (prospectId: string) =>
    authorizedRequest<ProspectProfileResponse>(`/v1/scouting/prospects/${encodeURIComponent(prospectId)}/profile`).then(normalizeProspectProfile),
  submitScoutingReport: (
    prospectId: string,
    body: { grade: number; round_projection: number | null; note: string; anonymous?: boolean },
  ) =>
    authorizedRequest<ScoutingMutationResponse>(
      `/v1/scouting/prospects/${encodeURIComponent(prospectId)}/report`,
      { method: "POST", jsonBody: body },
    ),
  deleteScoutingReport: (prospectId: string) =>
    authorizedRequest<ScoutingMutationResponse>(
      `/v1/scouting/prospects/${encodeURIComponent(prospectId)}/report`,
      { method: "DELETE" },
    ),
  addProspectToWatchlist: (prospectId: string) =>
    authorizedRequest<ScoutingMutationResponse>(
      `/v1/scouting/watchlist/${encodeURIComponent(prospectId)}`,
      { method: "POST" },
    ),
  removeProspectFromWatchlist: (prospectId: string) =>
    authorizedRequest<ScoutingMutationResponse>(
      `/v1/scouting/watchlist/${encodeURIComponent(prospectId)}`,
      { method: "DELETE" },
    ),

  // Live Draft (Revision 21) — see LiveDraftStateResponse's own comment.
  getLiveDraftDiscovery: (leagueId: string, signal?: AbortSignal) =>
    authorizedRequest<LiveDraftDiscoveryResponse>(`/v1/leagues/${encodeURIComponent(leagueId)}/live-draft`, { signal }),
  getLiveDraftState: (leagueId: string, draftId: string, lens: string, signal?: AbortSignal) =>
    authorizedRequest<LiveDraftStateResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/live-draft/${encodeURIComponent(draftId)}?lens=${encodeURIComponent(lens)}`,
      { signal },
    ),

  // Hypothetical mid-draft Trade Evaluator — the remaining-pick options to
  // populate the picker (already-drafted players come from
  // LiveDraftStateResponse.pick_rows, already on hand).
  getLiveDraftTradeEvaluatorOptions: (leagueId: string, draftId: string) =>
    authorizedRequest<LiveDraftTradeEvaluatorOptionsResponse>(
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
      lens: string;
    },
  ) =>
    authorizedRequest<LiveDraftTradeEvaluatorResponse>(
      `/v1/leagues/${encodeURIComponent(leagueId)}/live-draft/${encodeURIComponent(draftId)}/trade-evaluator`,
      {
        method: "POST",
        jsonBody: {
          send_pick_keys: body.sendPickKeys ?? [],
          receive_pick_keys: body.receivePickKeys ?? [],
          send_player_ids: body.sendPlayerIds ?? [],
          receive_player_ids: body.receivePlayerIds ?? [],
          lens: body.lens,
        },
      },
    ),

  // Founder-only internal product analytics — see FounderAnalyticsReport's
  // own comment. Server enforces the real app_metadata.founder_ops gate;
  // a non-founder caller gets a 403 ApiError here, not an empty report.
  getFounderAnalytics: (window: string = "7d") =>
    authorizedRequest<FounderAnalyticsResponse>(`/v1/founder/analytics?window=${encodeURIComponent(window)}`),
};
