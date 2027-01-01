// The one data source the Fantasy Sim screens read: the solo game, or a shared league seen from the member's own seat. Byte-identical web/mobile.
//
// A screen never asks which kind of game it is. It holds a game id; this file turns that id into the address of the same payloads
// (`/v1/sim/games/{id}/...` for a solo game, `/v1/sim/leagues/{id}/game/...` for a shared league) and, for the few writes, into the right
// call (a solo PUT, or a league command with its expected week). What a shared league cannot do (advance, undo, skip) is a small flag the
// server sends (`capabilities`), never a branch on the kind in a screen.
import type { SimBlockResponse, SimGameEnvelope, SimInboxResponse, SimLineupResponse, SimMakeRoomTo, SimPos, SimQueuedOffer, SimTradeResponse, SimWaiverClaim, SimWaiverResponse, SimCutResponse, SimGamePlayer } from "./simGame";
import { commandBody, commandIntent, leagueReasonMessage, sendOnce, type LeagueAway } from "./simLeagues";
import type { SimMySettings } from "./simMySettings";
import { tradeReasonMessage, type TradeResponse } from "./simFriendTrades";
import { realClaimsText, realKickoffText, type RealWeekState } from "./simReal";

export const SIM_LEAGUE_ID_PREFIX = "league:";

/**
 * What a game can show, read from its capabilities in one place. A real NFL league has no simulated model: no projection, grade, win chance,
 * power rank or ADP exists, so the piece that shows one is hidden whole (never a dash, "0.0" or an empty label). The solo game and a simulated
 * league leave the flags unset, which means "yes".
 */
export const simShowsProjections = (caps?: { projections?: boolean } | null): boolean => caps?.projections !== false;
export const simShowsGrades = (caps?: { grades?: boolean } | null): boolean => caps?.grades !== false;

/** The id the game screens hold for a shared league. */
export function simLeagueGameId(leagueId: string): string {
  return `${SIM_LEAGUE_ID_PREFIX}${leagueId}`;
}

/** The league id inside a game id, or null for a solo game. */
export function simLeagueIdOf(gameId: string): string | null {
  return gameId.startsWith(SIM_LEAGUE_ID_PREFIX) ? gameId.slice(SIM_LEAGUE_ID_PREFIX.length) : null;
}

/** The address every read both kinds share hangs off (`/home`, `/lineup`, `/players`, `/teams/{id}`, `/league` ...). */
export function simBase(gameId: string): string {
  const league = simLeagueIdOf(gameId);
  return league ? `/v1/sim/leagues/${encodeURIComponent(league)}/game` : `/v1/sim/games/${encodeURIComponent(gameId)}`;
}

export type SimWaiverKind = "claims" | "bidding" | "free";

/** What this game can do, read from the server for a shared league. A solo game can do everything. */
export interface SimCaps {
  kind: "solo" | "league";
  can_advance: boolean;
  can_undo: boolean;
  can_skip: boolean;
  can_revert: boolean;
  can_auto_manage: boolean;
  /** A played week's recap can be read on demand (a shared league has no Advance to hand it back). */
  can_recap: boolean;
  /** The season in review and Wrapped open once the season is over. */
  can_review: boolean;
  waiver_kind: SimWaiverKind;
  waiver_mode?: "worst" | "rolling" | "bidding";
  /** The next game, and when lineups, claims and cuts close for it (shared leagues only). */
  next_game_at: string | null;
  commands_close_at: string | null;
  closed: boolean;
  /** Trades between people, and the league chat, are open in this league. */
  people_trades: boolean;
  /** Trades with the AI teams are open (a league on simulated players). A solo game always has them. */
  ai_trades: boolean;
  /** The league has a trade block. A solo game reads its own setting. */
  block: boolean;
  chat: { enabled?: boolean } | null;
  ranked: boolean;
  /** "autopilot" while an AI GM plays this seat; the league's commissioner paused the clock. */
  seat_mode?: string | null;
  /** A friends league: you missed a week, or an AI GM runs your team (see `LeagueAway`). */
  away?: LeagueAway;
  paused?: boolean;
  budget_total?: number;
  budget_left?: number;
  /** A friends league only: this person's own choices for their seat ("My team settings"). Absent in a solo game. */
  my_settings?: SimMySettings;
  /** Your players who are in a trade both sides agreed to that has not gone through (a private league): they cannot be dropped or traded. */
  in_trade?: string[];
  /** A league on real NFL players and real scores (REAL_LEAGUES_ENABLED): no projections, grades or live scores, each player locks at his own kickoff, people-only trades. */
  real?: boolean;
  projections?: boolean;
  grades?: boolean;
  live_scores?: boolean;
  pickups?: boolean;
  /** The open week in plain words (where it is, when claims run, why it waits). */
  real_week?: RealWeekState;
}

export const SOLO_CAPS: SimCaps = {
  kind: "solo",
  can_advance: true,
  can_undo: true,
  can_skip: true,
  can_revert: true,
  can_auto_manage: true,
  can_recap: false,
  can_review: true,
  waiver_kind: "claims",
  next_game_at: null,
  commands_close_at: null,
  closed: false,
  people_trades: false,
  ai_trades: true,
  block: true,
  chat: null,
  ranked: false,
};

export function simCapsFrom(raw: Partial<SimCaps> | null | undefined): SimCaps {
  // A league server that sends neither trade flag has no trade routes for the solo screen to call.
  return raw && raw.kind === "league" ? { ...SOLO_CAPS, ai_trades: false, block: false, ...raw, kind: "league" } : SOLO_CAPS;
}

/** An offer in a shared league is answered later (an AI team within hours, a person when they open the league); in a solo game it answers at once. */
export function simAnswersLater(caps: SimCaps): boolean {
  return !caps.can_advance;
}

/** A shared league names who is dropped when an offer leaves a roster over the limit; a solo game makes room with a cut, IR or taxi move instead. */
export function simTradeNamesDrops(caps: SimCaps): boolean {
  return !caps.can_advance;
}

export type SimRequest = <T>(path: string, init?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; jsonBody?: unknown }) => Promise<T>;

interface LeagueReply {
  ok?: boolean;
  reason?: string;
  message?: string;
  duplicate?: boolean;
  claim_id?: string;
}

/** A league command, with the week it was meant for (the server refuses it when the week moved) and the one id of this action (`sendOnce`). */
async function leagueCommand(request: SimRequest, leagueId: string, cmd: Parameters<typeof commandBody>[0]): Promise<SimGameEnvelope> {
  const id = encodeURIComponent(leagueId);
  const lineup = await request<{ week?: number }>(`/v1/sim/leagues/${id}/game/lineup`);
  const reply = await sendOnce(`${leagueId}:${commandIntent(cmd)}`, (commandId) =>
    request<LeagueReply>(`/v1/sim/leagues/${id}/commands`, { method: "POST", jsonBody: commandBody(cmd, lineup.week ?? 0, commandId) }));
  const env: SimGameEnvelope & { claim_id?: string } = { ok: true, reason: reply.ok ? "" : reply.reason || "refused", is_premium: true, upsell: null, preview: null };
  if (!reply.ok) env.message = leagueReasonMessage(reply.reason ?? "", reply.message);
  if (reply.claim_id) env.claim_id = reply.claim_id;
  return env;
}

/** The writes a solo screen makes with its own routes, answered the way the solo routes answer, from a shared league's commands. */
export function simLeagueWrites(request: SimRequest, leagueId: string) {
  const id = encodeURIComponent(leagueId);
  const lineup = () => request<SimLineupResponse>(`/v1/sim/leagues/${id}/game/lineup`);
  const queued = async (): Promise<SimWaiverClaim[]> =>
    (await request<{ queued_claims?: SimWaiverClaim[] }>(`/v1/sim/leagues/${id}/game/players?page=1&page_size=1`)).queued_claims ?? [];
  return {
    async putLineup(body: { slots: { slot: string; player_id: string | null }[] }): Promise<SimLineupResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "lineup", slots: body.slots.map((s) => [s.slot, s.player_id] as [string, string | null]) });
      return env.reason ? env : { ...env, ...(await lineup()) };
    },
    async claim(body: { add: string; drop: string | null; start_slot: string | null; bid?: number }): Promise<SimWaiverResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "claim", add: body.add, drop: body.drop, start_slot: body.start_slot, ...(body.bid !== undefined ? { bid: body.bid } : {}) });
      return env.reason ? env : { ...env, claims: await queued() };
    },
    /** A real league's free pickup after the weekly run: the player joins the roster now (nothing is queued). */
    async pickup(body: { add: string; drop: string | null; start_slot: string | null }): Promise<SimWaiverResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "pickup", add: body.add, drop: body.drop, start_slot: body.start_slot });
      return env.reason ? env : { ...env, claims: await queued() };
    },
    async cancelClaim(claimId: string): Promise<SimWaiverResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "cancel_claim", id: claimId });
      return env.reason ? env : { ...env, claims: await queued() };
    },
    async cut(playerId: string): Promise<SimCutResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "cut", player: playerId });
      if (env.reason) return env;
      const now = await lineup();
      const roster: SimGamePlayer[] = [...(now.slots ?? []).map((s) => s.player).filter((p): p is SimGamePlayer => Boolean(p)), ...(now.bench ?? [])];
      return { ...env, roster };
    },
    /** "Auto-set best lineup": the league's own lineup command with the best lineup the server picks. */
    async autoLineup(): Promise<SimLineupResponse> {
      const env = await request<SimGameEnvelope>(`/v1/sim/leagues/${id}/game/lineup/auto`, { method: "POST", jsonBody: {} });
      if (env.reason) return { ...env, message: env.message ?? leagueReasonMessage(env.reason, env.message) };
      return { ...env, ...(await lineup()) };
    },
    /** Autosub: pick (or clear, with null) the bench player who fills in for one starter; the lineup comes back with it. */
    async setBackup(body: { starter: string; backup: string | null }): Promise<SimLineupResponse> {
      const env = await leagueCommand(request, leagueId, { kind: "backup", starter: body.starter, backup: body.backup });
      return env.reason ? env : { ...env, ...(await lineup()) };
    },
    /** There is no auto-manage or revert in a shared league: the capability flags hide them, and a stray call is answered plainly. */
    notAvailable(): SimLineupResponse {
      return { ok: true, reason: "not_available", message: "Your league plays on its own clock, so this is not available.", is_premium: true, upsell: null, preview: null };
    },
  };
}

/** The solo trade screen's reads and writes, answered from a shared league's seat (docs/fantasy-sim-api.md, "Trading with the AI teams of a friend league"). */
export function simLeagueTrades(request: SimRequest, leagueId: string) {
  const id = encodeURIComponent(leagueId);
  const base = `/v1/sim/leagues/${id}`;
  const week = async (): Promise<number> => (await request<{ week?: number }>(`${base}/game/lineup`)).week ?? 0;
  return {
    preview: (body: { partner: string; give: string[]; get: string[] }) => request<SimTradeResponse>(`${base}/game/trades/preview`, { method: "POST", jsonBody: body }),
    inbox: () => request<SimInboxResponse>(`${base}/game/inbox`),
    respond: (itemId: string, action: "accept" | "decline", room?: { make_room: string; make_room_to: SimMakeRoomTo }) =>
      sendOnce(`${leagueId}:respond:${itemId}:${action}:${room?.make_room ?? ""}`, (commandId) =>
        request<SimInboxResponse>(`${base}/game/inbox/${encodeURIComponent(itemId)}/respond`, {
          method: "POST",
          jsonBody: { action, command_id: commandId, ...(room ? { make_room: room.make_room } : {}) },
        })),
    block: () => request<SimBlockResponse>(`${base}/game/block`),
    putBlock: (body: { asset_id: string; on: boolean; looking_for?: SimPos | null }) =>
      sendOnce(`${leagueId}:block:${body.asset_id}:${body.on}:${body.looking_for ?? ""}`, (commandId) =>
        request<SimBlockResponse>(`${base}/game/block`, { method: "PUT", jsonBody: { ...body, command_id: commandId } })),
    /** "Send offer": the league's own offer route. It answers `queued` (answered later), never an executed trade. */
    async send(body: { partner: string; give: string[]; get: string[]; drops?: string[]; counter_of?: string }): Promise<SimTradeResponse> {
      // A counter closes the offer it answers (`trades/{id}/counter`); anything else is a new offer.
      const { counter_of: counterOf, partner, ...rest } = body;
      const intent = `${leagueId}:offer:${counterOf ?? partner}:${[...body.give].sort().join(",")}:${[...body.get].sort().join(",")}:${[...(body.drops ?? [])].sort().join(",")}`;
      const reply = await sendOnce(intent, async (commandId) =>
        request<TradeResponse>(counterOf ? `${base}/trades/${encodeURIComponent(counterOf)}/counter` : `${base}/trades/offer`, {
          method: "POST",
          jsonBody: { ...(counterOf ? {} : { partner }), ...rest, command_id: commandId, expected_week: await week() },
        }));
      const env: SimTradeResponse = { ok: true, reason: reply.ok ? "" : reply.reason || "refused", is_premium: true, upsell: null, preview: null, executed: false };
      if (!reply.ok) {
        env.message = tradeReasonMessage(reply.reason ?? "", reply.message);
        return env;
      }
      const queued: SimQueuedOffer = {
        trade_id: reply.trade_id ?? "",
        status: reply.status ?? "open",
        duplicate: Boolean(reply.duplicate),
        to_ai: Boolean(reply.to_ai),
        answer_by: reply.answer_by ?? null,
        paused: Boolean(reply.paused),
        answer_text: reply.answer_text ?? "",
        expires_after_week: reply.expires_after_week,
      };
      return { ...env, queued };
    },
  };
}

/** The sentence under a claim: when it settles and who wins a contest. A solo game settles when you advance; a league at game time. */
export function simClaimsNote(caps: SimCaps): string {
  if (caps.real) {
    const rule = caps.waiver_kind === "bidding" ? "The highest hidden bid wins, a tie goes to the team with the worse record, and only a winning bid costs budget."
      : caps.waiver_mode === "rolling" ? "They go in a rolling order: a team that wins a claim goes to the back." : "The team with the worst record goes first.";
    return `${realClaimsText(caps.real_week) || "Claims run on Wednesday, right after the week settles."} ${rule}`;
  }
  if (caps.can_advance) return "Claims resolve when you advance, before games are scored, worst record first. A claimed player can start that same week. Another team may get him first.";
  if (caps.waiver_kind === "bidding") return "Claims settle at game time, before games are scored. The highest hidden bid wins, a tie goes to the team with the worse record, and only a winning bid costs budget.";
  if (caps.waiver_mode === "rolling") return "Claims settle at game time, before games are scored, in a rolling order: a team that wins a claim goes to the back. A claimed player can start that same week.";
  return "Claims settle at game time, before games are scored, worst record first. A claimed player can start that same week. Another team may get him first.";
}

/** The word on a free agent's button: "Add" when the server would take a free pickup now, "Claim" (it runs with the weekly claims) when his game has started or he was just released. */
export function simAddLabel(caps: SimCaps | null | undefined, player: { locked?: boolean; on_waivers?: boolean }): "Add" | "Claim" {
  return caps?.real && (player.locked === true || player.on_waivers === true || caps.pickups === false) ? "Claim" : "Add";
}

export function simClaimsShort(caps: SimCaps): string {
  if (caps.real) return caps.real_week?.claims_run_at && realKickoffText(caps.real_week.claims_run_at) ? `Run ${realKickoffText(caps.real_week.claims_run_at)}, after the week settles.` : "Run Wednesday, after the week settles.";
  return caps.can_advance ? "Resolve at Advance, worst record first." : "Settle at game time.";
}

export function simClaimQueuedLine(caps: SimCaps, name: string): string {
  if (caps.real) return `Claim queued for ${name}. It runs ${caps.real_week?.claims_run_at && realKickoffText(caps.real_week.claims_run_at) ? realKickoffText(caps.real_week.claims_run_at) : "on Wednesday"}, after the week settles.`;
  return caps.can_advance ? `Claim queued for ${name}. It resolves when you advance the week.` : `Claim queued for ${name}. It settles at game time.`;
}
