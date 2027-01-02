"use client";

import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { PillRow } from "@/components/PillRow";
import { SectionHeading } from "@/components/SectionHeading";
import { SimGlyph } from "@/components/SimGlyph";
import { SimPlayerLine, SimTeamOpenContext, simToneInk, type SimCtx } from "@/components/SimGameParts";
import { useSimPicks } from "@/components/SimGameDynastyParts";
import { SimBlockView } from "@/components/SimTradeBlock";
import { SimOfferCard, SimOfferSide } from "@/components/SimOfferCard";
import { OfferSheet, TradeSectionList, useRunner, type Runner } from "@/components/SimTrades";
import { Tag } from "@/components/ui/Tag";
import { ToneBadge } from "@/components/ToneBadge";
import { SimTeamLink } from "@/components/SimGameParts";
import { SimMakeRoomSheet, type SimReserveState } from "@/components/SimGameReserves";
import { SimTradeMarket } from "@/components/SimTradeMarket";
import { SimTeamCard } from "@/components/SimTeamCard";
import { SkeletonCard, SkeletonRows } from "@/components/Skeleton";
import { api } from "@/lib/api";
import { shouldAnimateList, staggerDelay } from "@/lib/motion";
import { simGroupByPosition, simTradeFit, type SimAssetGroup } from "@/lib/simLayout";
import { SimTradeWarning } from "./SimTradeWarning";
import { simListStats } from "@/lib/simDraft";
import { simTeamsByPower } from "@/lib/simLeagueRosters";
import { simGroupsToSheetItems } from "@/lib/simTradeSheet";
import { untouchableBuilderNote } from "@/lib/simMySettings";
import { simAnswersLater, simLeagueIdOf, simTradeNamesDrops } from "@/lib/simSource";
import {
  TRADES_AI_PREVIEW_NOTE,
  TRADES_AI_TAG,
  TRADES_COUNTER_SEND_LABEL,
  TRADES_PERSON_READ,
  TRADES_SEND_LABEL,
  TRADES_WAITING_TITLE,
  TRADES_WITHDRAW_LABEL,
  dropsLine,
  dropsReady,
  outgoingLine,
  queuedLines,
  simpleBody,
  toggleDrop,
  tradeLedger,
  tradeRulesLine,
  tradeRulesShown,
  tradesPausedLine,
  type TradeCentre,
} from "@/lib/simFriendTrades";
import { simOfferExpiry } from "@/lib/simHomeView";
import { useSimLeagueRosters, type SimLeagueRostersState } from "@/lib/useSimLeagueRosters";
import { selectedItems } from "@/lib/tradeSheetPicker";
import { TapForWhyOff } from "@/components/ui/TapForWhy";
import { TradePickerSheet } from "@/components/TradePickerSheet";
import { TradeScale, type TradeScaleSide } from "@/components/ui/TradeScale";
import { TradeCard, type TradeCardAsset } from "@/components/ui/TradeCard";
import { simAcceptanceMeter, simScaleAsset } from "@/lib/tradeScale";
import {
  SIM_TRADE_EMPTY,
  type SimTradeSeed,
  simIsPick,
  simIsPickId,
  simPickLabelText,
  simPicksOf,
  simHeadshotId,
  simPositionsFor,
  simTradeMaxPerSide,
  simTradableIn,
  simSingletonWarnings,
  simSingletonRuleOn,
  simSingletonMessage,
  SIM_KD_LOCKED_NOTE,
  simTradeClosedReason,
  simSeedBlockedSide,
  simTradeSideFullText,
  simCounterDeltaLine,
  simLineupChangeLine,
  simTradeKey,
  simTradePayload,
  simTradeReducer,
  type SimTradeAction,
  simKeepResolved,
  simWithout,
  type SimResolvedOffer,
  type SimGamePlayer,
  type SimMakeRoomTo,
  simOfferRoomSpots,
  type SimInboxItem,
  type SimOutgoingOffer,
  type SimLeagueRosterTeam,
  type SimPickAsset,
  type SimTradeAsset,
  type SimTradeResponse,
  type SimTradeDraft,
  type SimTradeVerdict,
} from "@/lib/simGame";
import { PresenceList, PresenceSwap } from "@/components/ui/Presence";
import { TradeResolvedRow } from "@/components/ui/TradeResolvedRow";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";
import { Icon } from "@/components/ui/Icon";

/** "Scout" button for the partner list: opens the team's scouting sheet without picking it as the partner. */
function SimTeamScout({ teamId, name }: { teamId: string; name: string }) {
  const open = useContext(SimTeamOpenContext);
  if (!open) return null;
  return (
    <button
      type="button"
      className="tap-link inline-flex shrink-0 items-center gap-1 text-xs font-bold"
      style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
      aria-label={`Scout ${name}`}
      onClick={() => open(teamId)}
    >
      <SimGlyph name="team" size={13} />
      Scout
    </button>
  );
}

/** A sim player or pick as the shared trade card asset (avatar, name + position, "KC · Proj 14.2"; a pick gets the round pick avatar). */
function tradeAsset(p: SimTradeAsset): TradeCardAsset {
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? p.id : undefined };
}

/** How long an answered offer stays as its "Trade completed" / "Declined" row before it collapses away. */
const SIM_RESOLVED_LINGER_MS = 2000;

/** What a shared league adds to the solo screen: its trade centre (who is an AI team, the rules, the commissioner's queue, the league's trades) and the runner for its writes. */
export interface SimLeagueTradeKit {
  leagueId: string;
  centre: TradeCentre | null;
  failed: boolean;
  reload: () => void;
  runner: Runner;
}

/** Null in a solo game. In a league: reads the trade centre again after every move (`ctx.tick`). */
function useLeagueTradeKit(ctx: SimCtx): SimLeagueTradeKit | null {
  const leagueId = simLeagueIdOf(ctx.gameId);
  const on = simAnswersLater(ctx.caps) && leagueId !== null;
  const [read, setRead] = useState<{ key: string; centre: TradeCentre | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${leagueId}:${ctx.tick}:${attempt}`;
  useEffect(() => {
    if (!on || !leagueId) return;
    let cancelled = false;
    api
      .getLeagueTrades(leagueId)
      .then((body) => {
        if (!cancelled) setRead({ key, centre: body.ok ? body : null, failed: !body.ok });
      })
      .catch(() => {
        if (!cancelled) setRead({ key, centre: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [on, leagueId, key]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const { bump } = ctx;
  const runner = useRunner(leagueId ?? "", useCallback(() => bump(), [bump]));
  if (!on || !leagueId) return null;
  // The last good centre stays on screen while a newer read is on its way.
  return { leagueId, centre: read?.centre ?? null, failed: read?.failed ?? false, reload, runner };
}

/** An AI team says so; a person is not labelled. In a solo game every team is AI, so nothing is labelled. */
function aiTeamIds(kit: SimLeagueTradeKit | null): ReadonlySet<string> {
  return new Set((kit?.centre?.partners ?? []).filter((p) => p.is_ai).map((p) => p.team_id));
}

/** Your open offers in a league: who has each, when the answer comes, and a way to take it back. */
function OutgoingOffers({ ctx, items, kit }: { ctx: SimCtx; items: SimOutgoingOffer[]; kit: SimLeagueTradeKit }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const withdraw = async (offer: SimOutgoingOffer) => {
    if (busyId) return;
    setBusyId(offer.id);
    const out = await kit.runner.run("cancel", offer.id, null, simpleBody);
    setBusyId(null);
    if (!out) return;
    ctx.notify(out.kind === "done" ? `Offer to ${offer.to.name} withdrawn.` : out.kind === "refused" ? out.message : out.message, out.kind === "done" ? "muted" : "warning");
  };
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={TRADES_WAITING_TITLE} data-testid="sim-outgoing">
      <SectionHeading>{TRADES_WAITING_TITLE}</SectionHeading>
      <ul className="flex flex-col gap-2">
        {items.map((offer) => (
          <li key={offer.id} className="glass-surface flex flex-col gap-3 p-4" data-testid="sim-outgoing-card">
            <div className="flex items-center gap-3">
              <SimTeamLink teamId={offer.to.team_id} name={offer.to.name} size="card" hideName />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="break-words text-title-sm font-extrabold">{offer.to.name}</span>
                  {offer.to_ai ? <Tag label={TRADES_AI_TAG} /> : null}
                </span>
              </span>
              <ToneBadge label={simOfferExpiry(offer.expires_week, ctx.game.week)} color="var(--color-warning)" size="sm" />
            </div>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-outgoing-line">{outgoingLine(offer)}</p>
            <div className="flex flex-col gap-2">
              <SimOfferSide label="You give" tone="muted" assets={offer.you_give} onOpenPlayer={ctx.openPlayer} />
              <SimOfferSide label="You get" tone="success" assets={offer.you_get} onOpenPlayer={ctx.openPlayer} />
            </div>
            <Button size="sm" variant="secondary" fullWidth loading={busyId === offer.id} onClick={() => void withdraw(offer)}>{TRADES_WITHDRAW_LABEL}</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The commissioner's queue, the league's trades and your past offers, folded under the inbox: the people-to-people parts of the league's trade page. */
function TradeLedger({ kit }: { kit: SimLeagueTradeKit }) {
  const [open, setOpen] = useState<string | null>(null);
  const centre = kit.centre;
  if (!centre) return null;
  const sections = tradeLedger(centre);
  const offer = [...centre.waiting, ...centre.recent, ...centre.league].find((o) => o.id === open) ?? null;
  return (
    <>
      <TradeSectionList sections={sections} onOpen={(o) => setOpen(o.id)} />
      {offer ? <OfferSheet key={offer.id} offer={offer} centre={centre} runner={kit.runner} onClose={() => setOpen(null)} onCounter={() => setOpen(null)} /> : null}
    </>
  );
}

/** AI-proposed offers: accept or decline. They expire when the week advances. */
function Inbox({ drafting, ctx, teams, kit, onOffer, onCounterOffer }: { drafting?: boolean; ctx: SimCtx; teams: SimLeagueRosterTeam[] | undefined; kit: SimLeagueTradeKit | null; onOffer: (partner: string, get?: string, give?: string) => void; onCounterOffer: (partner: string, give: string[], get: string[], counterOf: string) => void }) {
  const { gameId, call } = ctx;
  const [items, setItems] = useState<SimInboxItem[] | null>(null);
  // A shared league also lists your own open offers: each says when its answer comes.
  const [outgoing, setOutgoing] = useState<SimOutgoingOffer[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"accept" | "decline" | null>(null);
  // Answered offers stay in the list a beat so the card can collapse into a "Trade completed" / "Declined" row (motion audit).
  const [resolved, setResolved] = useState<Record<string, SimResolvedOffer<SimInboxItem>>>({});
  // Offers being answered or looked up right now: a second tap in the same frame (state is stale there) must not send twice.
  const answering = useRef(new Set<string>());
  const responding = useRef(new Set<string>());
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  function settleOffer(item: SimInboxItem, kind: "accepted" | "declined", index: number) {
    setResolved((prev) => ({ ...prev, [item.id]: { item, kind, index } }));
    timers.current.push(
      window.setTimeout(() => {
        setResolved((prev) => {
          const { [item.id]: _gone, ...rest } = prev;
          return rest;
        });
      }, SIM_RESOLVED_LINGER_MS),
    );
  }
  function unsettleOffer(id: string) {
    setResolved((prev) => {
      const { [id]: _gone, ...rest } = prev;
      return rest;
    });
  }

  useEffect(() => {
    let cancelled = false;
    api
      .getSimInbox(gameId)
      .then((body) => {
        if (cancelled) return;
        setItems(body.items ?? []);
        setOutgoing(body.outgoing ?? []);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, attempt]);

  // Accepting an offer that would push the roster past the limit asks who to cut or move first (the Make room sheet), and the
  // server does that and the trade in one call. The offer card already warned about it.
  const [roomFor, setRoomFor] = useState<{ item: SimInboxItem; roster: SimGamePlayer[]; state: SimReserveState } | null>(null);
  // A league says how many players the roster must drop for this offer; the solo game works it out from its soft limit.
  const spotsFor = (item: SimInboxItem) => (item.needs ? item.needs.drops_needed : simOfferRoomSpots(item, ctx.game.pending?.roster_size, ctx.game.settings.roster_limit, (ctx.game.settings.limit_v ?? 0) >= 1));
  async function answer(item: SimInboxItem, action: "accept" | "decline") {
    const spots = action === "accept" ? spotsFor(item) : 0;
    if (spots > 1) {
      ctx.notify(`This offer needs ${spots} open roster spots. ${simTradeNamesDrops(ctx.caps) ? "Cut" : "Cut or move"} ${spots} players on your Team tab first.`, "warning");
      return;
    }
    if (spots === 1) {
      if (answering.current.has(item.id)) return;
      answering.current.add(item.id);
      setBusyId(item.id);
      setBusyAction("accept");
      const lineup = await api.getSimLineup(gameId).catch(() => null);
      answering.current.delete(item.id);
      setBusyId(null);
      setBusyAction(null);
      if (!lineup?.slots) {
        ctx.notify("Your roster didn't load. Try again.", SIM_NEGATIVE_TONE);
        return;
      }
      const leaving = new Set(item.you_give.map((a) => a.id));
      const roster = [...lineup.slots.flatMap((s) => (s.player ? [s.player] : [])), ...(lineup.bench ?? [])].filter((p) => !leaving.has(p.id));
      setRoomFor({ item, roster, state: { reserves: lineup.reserves, rosterSize: lineup.roster_size, rosterLimit: lineup.roster_limit } });
      return;
    }
    await respond(item, action);
  }

  async function respond(item: SimInboxItem, action: "accept" | "decline", room?: { make_room: string; make_room_to: SimMakeRoomTo }) {
    if (responding.current.has(item.id)) return;
    responding.current.add(item.id);
    setBusyId(item.id);
    setBusyAction(action);
    const at = Math.max(0, (items ?? []).findIndex((i) => i.id === item.id));
    const before = items;
    if (action === "decline") {
      setItems((prev) => (prev ? simWithout(prev, item.id) : prev)); // optimistic: a decline cannot fail the rules
      settleOffer(item, "declined", at);
    }
    const body = await call(() => api.respondSimInbox(gameId, item.id, action, room));
    responding.current.delete(item.id);
    setBusyId(null);
    setBusyAction(null);
    if (body) {
      if (action === "accept") settleOffer(item, body.executed || body.status === "review" ? "accepted" : "declined", at);
      setItems(body.items ?? []);
      setOutgoing(body.outgoing ?? []);
      if (action === "accept" && body.status === "review") ctx.notify(`You both agreed. The trade with ${item.from.name} now waits for the commissioner.`, "success");
      else ctx.notify(action === "accept" && body.executed ? `Trade completed with ${item.from.name}.` : `Declined ${item.from.name}'s offer.`, action === "accept" ? "success" : "muted");
      ctx.bump();
      void ctx.reloadGame();
    } else {
      unsettleOffer(item.id);
      // The offer is still open: put it back right away (offline, a decline would otherwise make it vanish), then refresh the list
      // so a card that really went stale (offer_invalid and friends) goes away.
      if (action === "decline" && before) setItems(before);
      api.getSimInbox(gameId).then((b) => { setItems(b.items ?? []); setOutgoing(b.outgoing ?? []); }).catch(() => {});
    }
  }

  // A failed re-read keeps the inbox on screen with a Retry strip; only with nothing loaded is it the error screen (lib/loadState.ts).
  if (failed && !items) return <EmptyState title={SIM_LOAD_ERROR.inbox} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => { setFailed(false); setAttempt((n) => n + 1); }} />;
  if (!items) return <SkeletonCard lines={4} />;
  const shown = simKeepResolved(items, resolved);
  if (shown.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {kit ? <OutgoingOffers ctx={ctx} items={outgoing} kit={kit} /> : null}
        <EmptyState title="No offers right now" subtitle={drafting || ctx.game.phase === "draft" ? "Other teams may make you an offer during the draft, or you can send one." : simAnswersLater(ctx.caps) ? "Offers from AI teams and from other managers show up here. They run out after the week they were made." : "AI managers send at most a few offers a week. They show up here and expire when you advance."} />
        {ctx.game.phase === "draft" ? null : <SimTradeMarket ctx={ctx} teams={teams} onOffer={onOffer} />}
      </div>
    );
  }
  const me = teams?.find((t) => t.is_you);
  return (
    <div className="flex flex-col gap-3">
      {failed ? <RefreshFailedStrip onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} /> : null}
      {roomFor ? (
        <SimMakeRoomSheet
          incoming={roomFor.item.you_get.find((p) => !simIsPick(p)) as SimGamePlayer}
          title="Make room for this trade"
          blurb={simTradeNamesDrops(ctx.caps) ? `Your roster is full. Pick who to cut and the trade with ${roomFor.item.from.name} goes through at the same time.` : `Your roster is full. Pick who to cut or move and the trade with ${roomFor.item.from.name} goes through at the same time.`}
          cutOnly={simTradeNamesDrops(ctx.caps)}
          roster={roomFor.roster}
          state={roomFor.state}
          onClose={() => setRoomFor(null)}
          onPick={async (other, to) => {
            const target = roomFor.item;
            setRoomFor(null);
            await respond(target, "accept", { make_room: other.id, make_room_to: to });
          }}
        />
      ) : null}
      <ul className="flex flex-col gap-2" aria-label="Trade offers">
        <PresenceList
          as="li"
          items={shown}
          getKey={(item) => item.id}
          render={(item, index) => (
            <OfferCard index={index} count={shown.length} item={item} ctx={ctx} me={me} partner={teams?.find((t) => t.team_id === item.from.team_id)} busy={busyId === item.id} busyAction={busyId === item.id ? busyAction : null} canTrade={Boolean(ctx.game.can_trade)} roomSpots={spotsFor(item)} resolved={resolved[item.id]?.kind ?? null} onRespond={answer} onCounter={(o) => onCounterOffer(o.from.team_id, o.you_give.map((a) => a.id), o.you_get.map((a) => a.id), o.id)} />
          )}
        />
      </ul>
      {kit ? <OutgoingOffers ctx={ctx} items={outgoing} kit={kit} /> : null}
      {ctx.game.phase === "draft" ? null : <SimTradeMarket ctx={ctx} teams={teams} onOffer={onOffer} />}
    </div>
  );
}

/** One AI offer: the shared offer card (faces, chips, Accept / Decline); an answered offer collapses into its "Trade completed" / "Declined" row. */
function OfferCard({ item, index, count, busy, busyAction, canTrade, roomSpots, resolved, onRespond, onCounter, ctx, me, partner }: { item: SimInboxItem; index: number; count: number; busy: boolean; busyAction: "accept" | "decline" | null; canTrade: boolean; roomSpots: number; resolved: "accepted" | "declined" | null; onRespond: (item: SimInboxItem, action: "accept" | "decline") => void; onCounter: (item: SimInboxItem) => void; ctx: SimCtx; me?: SimLeagueRosterTeam; partner?: SimLeagueRosterTeam }) {
  return (
    <div className="enter-rise" style={shouldAnimateList(count) ? { animationDelay: `${staggerDelay(index, count)}ms` } : undefined}>
      <PresenceSwap swapKey={resolved ?? "open"}>
      {resolved ? (
        <AccentCard accent={resolved === "accepted" ? "var(--color-success)" : "var(--color-border)"} compact as="div">
          <TradeResolvedRow kind={resolved} label={resolved === "accepted" ? `Trade completed with ${item.from.name}` : `Declined ${item.from.name}'s offer`} />
        </AccentCard>
      ) : (
        <SimOfferCard item={item} week={ctx.game.week} me={me} partner={partner} busy={busy} busyAction={busyAction} canTrade={canTrade} roomSpots={roomSpots} onRespond={onRespond} onCounter={onCounter} onOpenPlayer={ctx.openPlayer} />
      )}
      </PresenceSwap>
    </div>
  );
}

/**
 * The sim verdict under the scale: their reason in one plain line and, when they would counter, their counter as the
 * shared trade card (what moves, roster-after as the small meta line, the explanation behind "Show details"). Their
 * decision itself is the scale's meter and "Take their counter" is the scale's primary action, so there is no second
 * meter, orphan pill or button here.
 */
function VerdictCard({ verdict, onUseCounter }: { verdict: SimTradeVerdict; onUseCounter?: () => void }) {
  const chips = (verdict.chips ?? []).join(" \u00b7 ");
  const delta = simCounterDeltaLine(verdict.counter_delta);
  const lineup = simLineupChangeLine(verdict.your_lineup);
  return (
    <div data-testid="trade-verdict" className="enter-pop flex flex-col gap-2">
      <p className="text-sm" data-decision={verdict.decision}>
        {verdict.reason}
        {chips ? <span className="ml-1.5 text-xs font-bold " style={{ color: "var(--color-text-muted)" }}>{chips}</span> : null}
      </p>
      {lineup ? <p className="text-sm font-bold" data-testid="trade-lineup-line" style={{ color: simToneInk(lineup.tone) }}>{lineup.text}</p> : null}
      {verdict.decision === "counter" && verdict.counter ? (
        <TradeCard
          title="Their counter"
          mode="sim"
          send={verdict.counter.give.map(tradeAsset)}
          get={verdict.counter.get.map(tradeAsset)}
          note={delta}
          testId="counter-card"
        >
          {verdict.counter_note ? <p className="text-sm" data-testid="counter-note">{verdict.counter_note}</p> : null}
        </TradeCard>
      ) : null}
      {onUseCounter && verdict.decision === "counter" && verdict.counter ? <div><Button size="sm" variant="secondary" onClick={onUseCounter}>Use their counter</Button></div> : null}
    </div>
  );
}

/** Build an offer to any AI team, preview the (deterministic) verdict, then send it. */
function Builder({ ctx, seed, onSeedUsed, rosters, onRetryTeams, draft, dispatch, kit }: { ctx: SimCtx; seed: SimTradeSeed | null; onSeedUsed: () => void; rosters: SimLeagueRostersState; onRetryTeams: () => void; draft: SimTradeDraft; dispatch: Dispatch<SimTradeAction>; kit: SimLeagueTradeKit | null }) {
  const { gameId, game, call } = ctx;
  const [partnerLoaded, setPartnerLoaded] = useState<{ partner: string; players: SimGamePlayer[] } | null>(null);
  const [mine, setMine] = useState<SimGamePlayer[]>([]);
  // A failed roster load must not leave the builder silently empty ("nothing to trade").
  // Two reads, two flags: a failure of one never clears or hides the other, and data already on screen is kept.
  const [mineFailed, setMineFailed] = useState(false);
  const [partnerFailed, setPartnerFailed] = useState<string | null>(null);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  // The verdict is stored with the offer it answers, so a changed offer
  // never shows the old verdict (no reset effect needed).
  const [verdictFor, setVerdictFor] = useState<{ key: string; verdict: SimTradeVerdict | null; answer: SimTradeResponse | null } | null>(null);
  // A shared league: the offer is a counter to this offer of theirs, who you drop to stay within the roster limit, and the note that says it was sent.
  const [counterOf, setCounterOf] = useState<string | null>(null);
  const [dropsFor, setDropsFor] = useState<{ key: string; ids: string[] } | null>(null);
  const [sent, setSent] = useState<string[] | null>(null);
  // The offer a preview read is running for: the skeleton shows only while that is still the offer on screen, so changing or
  // emptying the offer meanwhile never leaves it up.
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  // The offer whose verdict read failed (or came back without one): it says so with a Retry, never a silent blank.
  const [previewFailedFor, setPreviewFailedFor] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  // A second tap on Send in the same frame must not send twice (state alone is stale inside the frame).
  const sendingRef = useRef(false);
  const [sheetSide, setSheetSide] = useState<"give" | "get" | null>(null);
  const closed = simTradeClosedReason(game);
  const teamId = game.you?.team_id;
  const maxPerSide = simTradeMaxPerSide(game.settings);
  const picks = useSimPicks(ctx);

  // Every partner's record, top assets, needs and depth from one request (the shared team card's data).
  const aiIds = useMemo(() => aiTeamIds(kit), [kit]);
  const aiOpen = ctx.caps.ai_trades;
  const teams = useMemo(() => (rosters.status === "ready" ? rosters.teams.filter((t) => !t.is_you && (aiOpen || !aiIds.has(t.team_id))) : null), [rosters, aiIds, aiOpen]);
  const teamsError = rosters.status === "error" ? (rosters.message ?? "We could not load the other teams. Check your connection and try again.") : null;

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, teamId)
      .then((b) => {
        if (cancelled) return;
        setMine([...(b.players ?? []), ...(b.ir ?? []), ...(b.taxi ?? [])]);
        setMineFailed(false);
      })
      .catch(() => {
        if (!cancelled) setMineFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, teamId, ctx.tick, rosterAttempt]);

  useEffect(() => {
    const partnerId = draft.partner;
    if (!partnerId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, partnerId)
      .then((b) => {
        if (cancelled) return;
        setPartnerLoaded({ partner: partnerId, players: [...(b.players ?? []), ...(b.ir ?? []), ...(b.taxi ?? [])] });
        setPartnerFailed(null);
      })
      .catch(() => {
        if (!cancelled) setPartnerFailed(partnerId);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, draft.partner, ctx.tick, rosterAttempt]);
  const partnerRoster = partnerLoaded && partnerLoaded.partner === draft.partner ? partnerLoaded.players : [];

  // "Trade for him" from the Players tab: preselect the partner and the player.
  useEffect(() => {
    if (!seed) return;
    // Adding to a side that is already full changes nothing, so say so instead of failing silently.
    if (simSeedBlockedSide(draft, seed, maxPerSide)) ctx.notify(simTradeSideFullText(maxPerSide), "warning");
    dispatch({ type: "seed", seed, max: maxPerSide });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a seed from a link or the inbox decides which offer this one counters
    setCounterOf(seed.counterOf ?? null);
    onSeedUsed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, onSeedUsed, maxPerSide]);

  // Teams keep one kicker and one defense: say so as the offer is built (only when it really causes it), and do not ask the AI about a deal that cannot be sent.
  const singleton = simSingletonRuleOn(game.settings) && draft.partner !== null ? simSingletonWarnings(mine, partnerRoster, draft.give, draft.get) : [];
  const singletonMessage = singleton.length ? simSingletonMessage(singleton, (teams?.find((t) => t.team_id === draft.partner)?.name) ?? "That team") : "";
  const key = simTradeKey(draft);
  const verdict = verdictFor && verdictFor.key === key ? verdictFor.verdict : null;
  // Preview the (deterministic) verdict for the current offer.
  useEffect(() => {
    const payload = simTradePayload(draft);
    if (!payload || closed || singletonMessage) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      setPreviewFor(key);
      setPreviewFailedFor((current) => (current === key ? null : current));
      const body = await call(() => api.previewSimTrade(gameId, payload));
      if (!cancelled) {
        setPreviewFor((current) => (current === key ? null : current));
        setVerdictFor({ key, verdict: body?.verdict ?? null, answer: body ?? null });
        // A person's team has no verdict, only the fairness read: that is an answer, not a failure.
        if (!body?.verdict && !body?.fair) setPreviewFailedFor(key);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
    // The key stands in for the draft contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, closed, gameId, singletonMessage, previewAttempt]);

  async function send(offer: { partner: string; give: string[]; get: string[]; drops?: string[]; counter_of?: string }) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    const body = await call(() => api.sendSimTrade(gameId, offer));
    sendingRef.current = false;
    setSending(false);
    if (!body) return;
    if (body.queued) {
      // A league never answers at once: say who has the offer and when the answer comes.
      setSent(queuedLines(body.queued, teams?.find((t) => t.team_id === offer.partner)?.name ?? "that team"));
      dispatch({ type: "clear" });
      setCounterOf(null);
      ctx.bump();
    } else if (body.executed) {
      ctx.notify("Trade completed. The players are on their new rosters.", "success");
      dispatch({ type: "clear" });
      ctx.bump();
      void ctx.reloadGame();
    } else if (body.verdict) {
      setVerdictFor({ key, verdict: body.verdict, answer: null });
    }
  }

  const partner = teams?.find((t) => t.team_id === draft.partner) ?? null;
  const teamOptions = useMemo(() => simTeamsByPower(teams ?? []), [teams]);

  if (closed) {
    return <EmptyState title="Trades are closed" subtitle={closed} />;
  }
  // The partner list never renders empty without saying why.
  if (teamsError && !teams) {
    return <EmptyState title={SIM_LOAD_ERROR.teams} subtitle={teamsError} actionLabel="Try again" onAction={onRetryTeams} />;
  }
  if ((mineFailed && mine.length === 0) || (partnerFailed !== null && partnerFailed === draft.partner && partnerRoster.length === 0)) {
    return <ErrorState bare message={SIM_LOAD_ERROR.roster} onRetry={() => setRosterAttempt((n) => n + 1)} />;
  }
  if (!teams) return <SkeletonRows count={4} />;
  if (teams.length === 0) return <EmptyState title="No teams to trade with" subtitle="This league has no other teams to trade with right now." />;

  // Picks ride in the same id-based draft as players; they take no roster spot.
  const myPicks = simPicksOf(picks, teamId);
  const theirPicks = simPicksOf(picks, partner?.team_id);
  const giveSelected: SimTradeAsset[] = [...mine, ...myPicks].filter((p) => draft.give.includes(p.id));
  const getSelected: SimTradeAsset[] = [...partnerRoster, ...theirPicks].filter((p) => draft.get.includes(p.id));
  const soft = (game.settings.limit_v ?? 0) >= 1; // the soft roster limit: over the limit only blocks adding players
  // Only the active roster counts toward the limit: IR and taxi players neither fill a spot nor free one when traded away.
  const fit = simTradeFit(mine.filter((p) => (p.squad ?? "roster") === "roster").length, game.settings.roster_limit, giveSelected.filter((p) => !simIsPick(p) && (p.squad ?? "roster") === "roster").length, getSelected.filter((p) => !simIsPick(p)).length, soft);
  // The picker's groups: players by position, then a Picks group; the same shape feeds the page summaries.
  const marksNote = untouchableBuilderNote([...mine, ...partnerRoster]);
  const groupsFor = (players: SimGamePlayer[], pickList: SimPickAsset[]): SimAssetGroup<SimTradeAsset>[] => {
    const groups: SimAssetGroup<SimTradeAsset>[] = simGroupByPosition(players.filter((p) => simTradableIn(game.settings, p.pos) && !p.untouchable), simPositionsFor(game.settings.slots)); // an Untouchable player is in no offer: he is not in the list
    if (pickList.length > 0) groups.push({ key: "PICK", label: "Picks", kind: "pick", items: pickList });
    return groups;
  };
  const describePick = (p: SimTradeAsset) => {
    const pick = p as SimPickAsset;
    return { label: `${simPickLabelText(pick)}${pick.own === false ? ` via ${pick.orig_team_name}` : ""}`, detail: null, round: pick.round, group: `${pick.season_label || pick.season} picks` };
  };
  const toItems = (groups: SimAssetGroup<SimTradeAsset>[]) => simGroupsToSheetItems(groups, simHeadshotId, describePick);
  const sheetItems = sheetSide ? toItems(groupsFor(sheetSide === "give" ? mine : partnerRoster, sheetSide === "give" ? myPicks : theirPicks)) : [];
  // A shared league answers later and names who is dropped; a solo game answers now and makes room with a cut, IR or taxi move.
  const later = simAnswersLater(ctx.caps);
  const answer = verdictFor && verdictFor.key === key ? verdictFor.answer : null;
  const need = later ? answer?.needs?.drops_needed ?? 0 : 0;
  const drops = dropsFor && dropsFor.key === key ? dropsFor.ids : [];
  const dropPool = [...mine.filter((p) => !draft.give.includes(p.id)), ...partnerRoster.filter((p) => draft.get.includes(p.id))].filter((p) => (p.squad ?? "roster") === "roster");
  const useCounter = later && verdict?.decision === "counter" && verdict.counter ? verdict.counter : null;
  const toScaleAsset = (asset: SimTradeAsset): TradeCardAsset => {
    const a = simScaleAsset(asset);
    return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? asset.id : undefined, onOpen: a.source ? () => ctx.openPlayer(a.source!) : undefined };
  };

  return (
    <div className="flex flex-col gap-3">
      {sent ? (
        <AccentCard accent="var(--color-success)" compact as="div">
          <div className="flex flex-col gap-2" data-testid="trades-sent" role="status">
            {sent.map((line) => <p key={line} className="text-sm">{line}</p>)}
            <Button fullWidth onClick={() => setSent(null)}>Done</Button>
          </div>
        </AccentCard>
      ) : null}
      <section className="flex flex-col gap-2" aria-label="Trade partner">
        <SectionHeading note={partner ? undefined : "Pick a team to trade with."}>Partner</SectionHeading>
        {partner ? (
          <>
            <SimTeamCard team={partner} selected trailing={aiIds.has(partner.team_id) ? <Tag label={TRADES_AI_TAG} /> : undefined} />
            <div className="flex items-center justify-between gap-2">
              <Button size="sm" variant="secondary" onClick={() => { setCounterOf(null); dispatch({ type: "partner", teamId: "" }); }}>Change partner</Button>
              <SimTeamScout teamId={partner.team_id} name={partner.name} />
            </div>
            {marksNote ? <p className="text-label" role="note" data-testid="untouchable-note" style={{ color: "var(--color-text-secondary)" }}>{marksNote}</p> : null}
          </>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Teams">
            {teamOptions.map((team) => (
              <li key={team.team_id}>
                <SimTeamCard team={team} dense openLabel="Trade with this team" trailing={aiIds.has(team.team_id) ? <Tag label={TRADES_AI_TAG} /> : undefined} onOpen={(id) => dispatch({ type: "partner", teamId: id })} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {partner ? (
        <>
          <TradeScale
            giveLabel="You send"
            getLabel="You receive"
            mode="sim"
            max={maxPerSide}
            give={giveSelected.map(toScaleAsset)}
            get={getSelected.map(toScaleAsset)}
            meter={simAcceptanceMeter(verdict?.decision ?? null)}
            addHint={{ give: picks?.you?.length ? "Players or picks from your team" : "From your roster", get: `From ${partner.name}` }}
            onAdd={(side: TradeScaleSide) => setSheetSide(side)}
            onRemove={(side, assetKey) => dispatch({ type: "toggle", side, id: assetKey, max: maxPerSide })}
            footer={
              <p className="text-xs" style={{ color: (fit.blocked && !later) || (fit.over && !soft) ? "var(--color-warning)" : "var(--color-text-muted)" }} data-testid="trade-fit">
                Your roster after: {fit.after}/{game.settings.roster_limit}
                {later && fit.over ? ` (name ${fit.over} to drop)` : fit.blocked ? ": roster is full, so cut or trade someone first to add players" : fit.over ? (soft ? ` (over by ${fit.over})` : ` (cut ${fit.over} after the trade)`) : fit.room ? ` (${fit.room} open)` : ""}
              </p>
            }
            verdict={
              <div aria-live="polite" className="flex flex-col gap-2">
                {singletonMessage ? <SimTradeWarning message={singletonMessage} /> : null}
                {(game.settings.kd_v ?? 0) < 1 ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="trade-kd-locked">{SIM_KD_LOCKED_NOTE}</p> : null}
                {previewFor === key && simTradePayload(draft) && !verdict && !singletonMessage ? <SkeletonCard lines={3} /> : null}
                {previewFailedFor === key && !verdict && previewFor !== key && simTradePayload(draft) && !singletonMessage ? (
                  <div className="flex flex-col gap-2" role="alert" data-testid="trade-verdict-failed">
                    <p className="text-sm">We could not check this offer. Check your connection and try again.</p>
                    <div>
                      <Button size="sm" variant="secondary" onClick={() => setPreviewAttempt((n) => n + 1)}>Try again</Button>
                    </div>
                  </div>
                ) : null}
                {verdict && !singletonMessage ? (
                  <VerdictCard
                    key={`${key}-${verdict.decision}`}
                    verdict={verdict}
                    onUseCounter={useCounter ? () => dispatch({ type: "load", give: useCounter.give.map((p) => p.id), get: useCounter.get.map((p) => p.id), max: maxPerSide }) : undefined}
                  />
                ) : null}
                {later && verdict && answer && !singletonMessage ? (
                  <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="trade-answer-note">{`${TRADES_AI_PREVIEW_NOTE} ${answer.answer?.text ?? ""}`.trim()}</p>
                ) : null}
                {later && !verdict && answer?.fair && !singletonMessage ? (
                  <div className="flex flex-col gap-1" data-testid="trade-fair">
                    <p className="text-sm">{answer.fair.text}</p>
                    <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{TRADES_PERSON_READ}</p>
                  </div>
                ) : null}
                {later && need > 0 && !singletonMessage ? (
                  <div className="flex flex-col gap-1" data-testid="trade-drops">
                    <p className="text-sm">{dropsLine(need, answer?.needs?.must_drop_positions)}</p>
                    <ul className="flex flex-col">
                      {dropPool.map((p) => (
                        <li key={p.id}>
                          <SimPlayerLine
                            player={p}
                            week={game.week}
                            stats={simListStats(p, { adp: false })}
                            onOpen={ctx.openPlayer}
                            selected={drops.includes(p.id)}
                            trailing={<Button size="sm" variant={drops.includes(p.id) ? "primary" : "secondary"} onClick={() => setDropsFor({ key, ids: toggleDrop(drops, p.id, need) })}>{drops.includes(p.id) ? "Dropping" : "Drop"}</Button>}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            }
            onSend={
              later
                ? answer
                  ? () => { const payload = simTradePayload(draft); if (payload) void send({ ...payload, ...(drops.length ? { drops } : {}), ...(counterOf ? { counter_of: counterOf } : {}) }); }
                  : undefined
                : verdict?.decision === "accept"
                  ? () => { const payload = simTradePayload(draft); if (payload) void send(payload); }
                  : verdict?.decision === "counter" && verdict.counter && draft.partner
                    ? () => void send({ partner: draft.partner as string, give: verdict.counter!.give.map((p) => p.id), get: verdict.counter!.get.map((p) => p.id) })
                    : undefined
            }
            sendLabel={later ? (counterOf ? TRADES_COUNTER_SEND_LABEL : TRADES_SEND_LABEL) : verdict?.decision === "counter" ? "Take their counter" : undefined}
            canSend={(!fit.blocked || later) && !singletonMessage && (!later || dropsReady(drops, need))}
            sending={sending}
          />
        </>
      ) : null}

      {partner && sheetSide ? (
        <TradePickerSheet
          key={sheetSide}
          title={sheetSide === "give" ? "You send" : "You receive"}
          subtitle={sheetSide === "give" ? "From your team" : `From ${partner.name}`}
          // verdict-color-ok: the trade sheet maps tone "danger" to the neutral grey send-side dot (sideDotColor), never red
          tone={sheetSide === "give" ? "danger" : "success"}
          items={sheetItems}
          initialSelected={(sheetSide === "give" ? draft.give : draft.get).map((id) => `${simIsPickId(id) ? "pick" : "player"}:${id}`)}
          max={maxPerSide}
          onApply={(keys) => {
            dispatch({ type: "set", side: sheetSide, ids: selectedItems(sheetItems, keys).map((i) => i.id), max: maxPerSide });
            setSheetSide(null);
          }}
          onClose={() => setSheetSide(null)}
          flexFilter={game.settings.slots.includes("FLEX")}
          renderPlayerRow={(item, { on, blocked, toggle }) => {
            const player = item.ref as SimGamePlayer;
            return (
              <SimPlayerLine
                player={player}
                week={game.week}
                stats={simListStats(player, { adp: false })}
                selected={on}
                onOpen={ctx.openPlayer}
                trailing={
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`${on ? "Remove" : "Add"} ${player.name}`}
                    disabled={blocked}
                    className="tps-check relative after:absolute after:-inset-[4px] after:content-['']"
                    data-on={on ? "true" : "false"}
                    style={{ width: "2.25rem", height: "2.25rem", opacity: blocked ? 0.45 : undefined }}
                    onClick={toggle}
                  >
                    {on ? <Icon name="check" size="sm" /> : null}
                  </button>
                }
              />
            );
          }}
        />
      ) : null}
    </div>
  );
}

/** Trades tab: your inbox of AI offers and the offer builder. */
export function SimTradesTab({
  ctx,
  seed,
  onSeedUsed,
  drafting = false,
}: {
  ctx: SimCtx;
  seed: SimTradeSeed | null;
  onSeedUsed: () => void;
  /** Shown inside a draft room (the first draft or a yearly rookie draft). */
  drafting?: boolean;
}) {
  const [mode, setMode] = useState<"inbox" | "build" | "block">(seed ? "build" : "inbox");
  // The half-built offer lives here, not in the builder, so flipping to Inbox or My block and back keeps it.
  const [draft, dispatch] = useReducer(simTradeReducer, SIM_TRADE_EMPTY);
  const offers = ctx.game.pending?.inbox ?? 0;
  const [prevSeed, setPrevSeed] = useState(seed);
  // "Make an offer" from the block view seeds the builder locally (partner + the asset asked for).
  const [blockSeed, setBlockSeed] = useState<SimTradeSeed | null>(null);
  if (seed && seed !== prevSeed) {
    setPrevSeed(seed);
    setMode("build");
  }
  // No trade block while a draft is under way: every team is still filling its roster, and the server has no block to read yet.
  const hasBlock = (ctx.game.settings.block_v ?? 0) >= 1 && ctx.caps.block && ctx.game.phase !== "draft";
  const kit = useLeagueTradeKit(ctx);
  // One roster read feeds the offer chips (your needs, their needs) and the best fits under the inbox.
  const [teamsAttempt, setTeamsAttempt] = useState(0);
  const rosters = useSimLeagueRosters(ctx.gameId, ctx.tick, teamsAttempt, true, ctx.game.phase === "draft");
  const rosterTeams = rosters.status === "ready" ? rosters.teams : undefined;
  // A league with no AI trades and no trades between people has nothing here to open.
  if (!ctx.caps.ai_trades && !ctx.caps.people_trades) return <EmptyState title="Trades are not open yet" subtitle="Trades between managers will show up here." />;
  const centre = kit?.centre ?? null;
  return (
    <TapForWhyOff>
    <div className="flex flex-col gap-3">
      {kit?.failed && !centre ? <RefreshFailedStrip text="The league's trade rules didn't load. Try again." onRetry={kit.reload} /> : null}
      {centre ? (
        <div className="flex flex-col gap-1" data-testid="trades-league-notes">
          {tradeRulesShown(centre) && ctx.game.phase !== "draft" ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="trades-rules">{tradeRulesLine(centre)}</p> : null}
          {tradesPausedLine(centre) ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="trades-paused">{tradesPausedLine(centre)}</p> : null}
        </div>
      ) : null}
      <PillRow
        ariaLabel="Trades view"
        variant="fill"
        options={[
          { label: `Inbox${offers ? ` ${offers}` : ""}`, value: "inbox", glyph: "inbox" },
          { label: "Make an offer", value: "build", glyph: "build" },
          ...(hasBlock ? [{ label: "My block", value: "block", glyph: "mine" as const }] : []),
        ]}
        active={mode}
        onSelect={(value) => setMode(value as "inbox" | "build" | "block")}
      />
      {!ctx.game.can_trade && mode === "inbox" ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simTradeClosedReason(ctx.game)}</p> : null}
      {mode === "inbox" ? (
        <Inbox drafting={drafting} ctx={ctx} teams={rosterTeams} onOffer={(partner, get, give) => { setBlockSeed({ partner, get, give }); setMode("build"); }} onCounterOffer={(partner, give, get, counterOf) => { setBlockSeed({ partner, fill: { give, get }, counterOf: kit ? counterOf : undefined }); setMode("build"); }} kit={kit} />
      ) : mode === "block" ? (
        <SimBlockView ctx={ctx} onMakeOffer={(partner, get) => { setBlockSeed({ partner, get }); setMode("build"); }} />
      ) : (
        <Builder kit={kit} ctx={ctx} draft={draft} dispatch={dispatch} rosters={rosters} onRetryTeams={() => setTeamsAttempt((n) => n + 1)} seed={blockSeed ?? seed} onSeedUsed={() => { setBlockSeed(null); onSeedUsed(); }} />
      )}
      {mode === "inbox" && kit ? <TradeLedger kit={kit} /> : null}
    </div>
    </TapForWhyOff>
  );
}

export type { SimTradeDraft };
