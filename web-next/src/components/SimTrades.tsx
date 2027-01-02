"use client";

import { DeskGrid } from "@/components/ui/DeskColumns";
import { useCallback, useState } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { PillRow } from "@/components/PillRow";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { LeaguePlayerRow } from "@/components/SimLeagueParts";
import { useLeagueLoad } from "@/components/SimLeagueHooks";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ExpandRow } from "@/components/ui/ExpandRow";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { createSingleFlight } from "@/lib/latestRequest";
import { simErrorText } from "@/lib/simErrorText";
import {
  EMPTY_DRAFT,
  TRADES_ACCEPT_LABEL,
  TRADES_AI_TAG,
  TRADES_APPROVE_LABEL,
  TRADES_BACK,
  TRADES_CANCEL_LABEL,
  TRADES_COUNTER_LABEL,
  TRADES_COUNTER_SEND_LABEL,
  TRADES_COUNTER_TITLE,
  TRADES_DECLINE_LABEL,
  TRADES_DONE,
  TRADES_DROP_TITLE,
  TRADES_LOAD_ERROR,
  TRADES_MAKER_TITLE,
  TRADES_MAKE_LABEL,
  TRADES_NEXT,
  TRADES_PARTNER_TITLE,
  TRADES_PICK_PLAYERS,
  TRADES_SEND_LABEL,
  TRADES_TITLE,
  TRADES_VETO_LABEL,
  TRADES_YOU_GET,
  TRADES_YOU_SEND,
  acceptBody,
  acceptLines,
  aiAnswerLine,
  approveBody,
  atLimit,
  canMakeOffer,
  canReview,
  counterBody,
  counterDraft,
  dropPool,
  dropsDisabledReason,
  dropsLine,
  dropsNeeded,
  dropsReady,
  expiresLine,
  expiresLineFor,
  fairText,
  leaguePlayerOf,
  limitLine,
  noOfferLine,
  offerBody,
  offerRowLine,
  offerSheetTitle,
  offerSideLists,
  offerSides,
  offerTag,
  offerTitle,
  playerLine,
  pruneDraft,
  reviewLine,
  reviewNote,
  sideTotalText,
  simpleBody,
  startStep,
  stepAfter,
  summaryLines,
  togglePlayer,
  toggleDrop,
  tradeIntent,
  tradeOutcome,
  tradeReasonMessage,
  tradeRoute,
  tradeRulesLine,
  tradeRulesShown,
  tradesNoneLine,
  tradeSections,
  tradesBlocked,
  tradesClosedLine,
  tradesPausedLine,
  type OutcomeContext,
  type TradeAction,
  type TradeCentre,
  type TradeDraft,
  type TradeOffer,
  type TradeOutcome,
  type TradeSection,
  type TradePlayer,
  type TradeStep,
} from "@/lib/simFriendTrades";
import { createCommandIds, LEAGUE_REFRESH_ERROR } from "@/lib/simLeagues";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * The people-only trade page of a friend league on real players: offers waiting for your answer, trades waiting for the commissioner, your open offers, then league trades
 * and your past offers folded away. One sheet opens an offer (accept, decline, counter, cancel, approve, veto); one sheet makes an offer in
 * three steps (who, which players, review). Mobile twin: mobile/src/components/SimTradesViews.tsx. Words and rules: lib/simFriendTrades.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;

export type Runner = {
  busy: boolean;
  run: (action: TradeAction, offerId: string | null, draft: TradeDraft | null, build: (commandId: string) => object, ctx?: OutcomeContext) => Promise<TradeOutcome> | undefined;
};

/** One write at a time (a double tap sends once) and one command id per thing the person is doing, kept for a retry after a lost connection. */
export function useRunner(id: string, reload: () => void): Runner {
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());
  const [busy, setBusy] = useState(false);
  const run = useCallback<Runner["run"]>(
    (action, offerId, draft, build, ctx = {}) =>
      flight.run(async () => {
        setBusy(true);
        const intent = tradeIntent(action, offerId, draft ?? undefined);
        let res = null;
        let failure: unknown = null;
        try {
          res = await api.tradeAction(id, tradeRoute(action, offerId ?? undefined), build(ids.idFor(intent)));
        } catch (e) {
          failure = e;
        }
        const out = tradeOutcome(action, res, failure, ctx);
        setBusy(false);
        if (out.kind === "retry") return failure ? ({ kind: "retry", message: simErrorText(failure, out.message) } as TradeOutcome) : out;
        ids.settle(intent);
        reload();
        return out;
      }),
    [flight, ids, id, reload],
  );
  return { busy, run };
}

function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>{text}</p> : null;
}

function DoneNote({ lines, onDone }: { lines: string[]; onDone: () => void }) {
  return (
    <div className="flex flex-col gap-4" data-testid="trades-done">
      <div className="flex flex-col gap-1" role="status">
        {lines.map((l) => <p key={l} className="text-sm">{l}</p>)}
      </div>
      <Button fullWidth onClick={onDone}>{TRADES_DONE}</Button>
    </div>
  );
}

function Players({ players, label }: { players: TradePlayer[]; label: string }) {
  return (
    <div className="flex flex-col gap-2" data-testid={`trades-side-${label}`}>
      <SectionHeading note={sideTotalText(players)}>{label}</SectionHeading>
      <Surface padding="none">
        {players.map((p) => <LeaguePlayerRow key={p.id} player={leaguePlayerOf(p)} subtitle={playerLine(p)} />)}
      </Surface>
    </div>
  );
}

/** Who you drop: your roster after the trade. Pick exactly as many as the trade needs. */
function DropPicker({ pool, drops, need, positions, onChange }: { pool: TradePlayer[]; drops: string[]; need: number; positions?: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="flex flex-col gap-2" data-testid="trades-drops">
      <SectionHeading note={dropsLine(need, positions)}>{TRADES_DROP_TITLE}</SectionHeading>
      <Surface padding="none">
        {pool.map((p) => (
          <LeaguePlayerRow
            key={p.id}
            player={leaguePlayerOf(p)}
            subtitle={playerLine(p)}
            trailing={drops.includes(p.id) ? <Tag label="Drop" tone="caution" /> : undefined}
            onPress={() => onChange(toggleDrop(drops, p.id, need))}
          />
        ))}
      </Surface>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------ one offer

export function OfferSheet({ offer, centre, runner, onClose, onCounter }: { offer: TradeOffer; centre: TradeCentre; runner: Runner; onClose: () => void; onCounter: (offer: TradeOffer) => void }) {
  const [confirm, setConfirm] = useState<TradeAction | null>(null);
  const [drops, setDrops] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [lines, setLines] = useState<string[] | null>(null);
  const sides = offerSides(offer);
  const mine = centre.you.roster?.players ?? [];
  const [asked, setAsked] = useState<{ need: number; positions: string[] } | null>(null);
  const need = Math.max(offer.needs?.drops_needed ?? 0, asked?.need ?? 0);
  const pool = dropPool(mine, sides.get, sides.send.map((p) => p.id), sides.get.map((p) => p.id));
  const dropped = pool.filter((p) => drops.includes(p.id));
  const note = offer.direction === "league" ? "" : reviewNote(centre, sides.other.team_id);
  const review = reviewLine(offer, centre.is_commissioner);
  const submit = async (action: TradeAction) => {
    setError("");
    const build = (cid: string) => (action === "accept" ? acceptBody(cid, centre.week, drops) : action === "approve" ? approveBody(cid, centre.week) : simpleBody(cid));
    const out = await runner.run(action, offer.id, null, build, { team: sides.other.name, receives: sides.get.map((p) => p.name).join(", ") });
    if (!out) return;
    if (out.kind === "done") setLines(out.lines);
    else {
      setError(out.message);
      if (out.kind === "refused") {
        if (out.needDrops !== undefined) setAsked({ need: out.needDrops, positions: out.positions ?? [] });
        setDrops([]);
        setConfirm(null);
      }
    }
  };

  let body;
  if (lines) body = <DoneNote lines={lines} onDone={onClose} />;
  else if (confirm) {
    const text =
      confirm === "accept" ? acceptLines(offer, dropped) : summaryLines(offer);
    const label = confirm === "accept" ? TRADES_ACCEPT_LABEL : confirm === "approve" ? TRADES_APPROVE_LABEL : TRADES_VETO_LABEL;
    const after =
      confirm === "veto" ? "The trade is called off and nobody moves." : confirm === "approve" ? "The trade goes through now." : note || "The trade goes through now.";
    body = (
      <div className="flex flex-col gap-4" data-testid="trades-confirm">
        <div className="flex flex-col gap-1">
          {text.map((l) => <p key={l} className="text-sm">{l}</p>)}
          <p className="text-sm" style={muted}>{after}</p>
        </div>
        <Problem text={error} />
        <Button fullWidth variant={confirm === "veto" ? "danger" : "primary"} loading={runner.busy} onClick={() => void submit(confirm)}>{label}</Button>
        <Button variant="ghost" onClick={() => setConfirm(null)}>{TRADES_BACK}</Button>
      </div>
    );
  } else {
    const c = offer.can;
    body = (
      <div className="flex flex-col gap-4" data-testid="trades-offer">
        {offerSideLists(offer).map((s) => <Players key={s.title} label={s.title} players={s.players} />)}
        {offer.from_drops.length + offer.to_drops.length > 0 ? <p className="text-sm" style={muted}>{summaryLines(offer).filter((l) => / drops? /.test(l)).join(" ")}</p> : null}
        <div className="flex flex-col gap-1">
          {fairText(offer) ? <p className="text-sm">{fairText(offer)}</p> : null}
          {review ? <p className="text-sm" style={muted} data-testid="trades-review-line">{review}</p> : null}
          {offer.status === "open" ? <p className="text-sm" style={muted}>{expiresLine(offer)}</p> : null}
          {offer.closed_text ? <p className="text-sm" style={muted}>{offer.closed_text}</p> : null}
          {offer.ai?.side === "to" && offer.ai.waiting ? <p className="text-sm" style={muted} data-testid="trades-ai-wait">{`${offer.to_team.name} is an AI team. ${aiAnswerLine(offer.ai) || "It answers before the next game."}`}</p> : null}
          {offer.ai?.side === "to" && offer.ai.answer?.counter_note ? <p className="text-sm" style={muted} data-testid="trades-ai-counter-note">{offer.ai.answer.counter_note}</p> : null}
          {offer.ai?.side === "from" && offer.ai.note ? <p className="text-sm" style={muted} data-testid="trades-ai-note">{offer.ai.note}</p> : null}
          {c.accept && note ? <p className="text-sm" style={muted}>{note}</p> : null}
        </div>
        {c.accept && need > 0 ? <DropPicker pool={pool} drops={drops} need={need} positions={asked?.positions ?? offer.needs?.must_drop_positions} onChange={setDrops} /> : null}
        <Problem text={error} />
        {c.accept ? <Button fullWidth disabled={!dropsReady(drops, need)} disabledReason={dropsDisabledReason(drops, need)} onClick={() => setConfirm("accept")}>{TRADES_ACCEPT_LABEL}</Button> : null}
        {c.approve ? <Button fullWidth onClick={() => setConfirm("approve")}>{TRADES_APPROVE_LABEL}</Button> : null}
        {c.counter ? <Button fullWidth variant="secondary" onClick={() => onCounter(offer)}>{TRADES_COUNTER_LABEL}</Button> : null}
        {c.decline ? <Button fullWidth variant="secondary" loading={runner.busy} onClick={() => void submit("decline")}>{TRADES_DECLINE_LABEL}</Button> : null}
        {c.cancel ? <Button fullWidth variant="secondary" loading={runner.busy} onClick={() => void submit("cancel")}>{TRADES_CANCEL_LABEL}</Button> : null}
        {c.veto ? <Button fullWidth variant="danger" onClick={() => setConfirm("veto")}>{TRADES_VETO_LABEL}</Button> : null}
      </div>
    );
  }
  return <Sheet open onClose={onClose} title={offerSheetTitle(offer)} size="md" testId="trades-offer-sheet">{body}</Sheet>;
}

// ----------------------------------------------------------------------------------------------------------- the maker

const SIDES = [
  { label: TRADES_YOU_SEND, value: "give" },
  { label: TRADES_YOU_GET, value: "get" },
];

function MakerSheet({ id, centre, runner, start, onClose }: { id: string; centre: TradeCentre; runner: Runner; start: TradeDraft; onClose: () => void }) {
  const [draft, setDraft] = useState<TradeDraft>(start);
  const [step, setStep] = useState<TradeStep>(startStep(start));
  const [side, setSide] = useState<"give" | "get">("give");
  const [error, setError] = useState("");
  const [lines, setLines] = useState<string[] | null>(null);
  const [sentId, setSentId] = useState("");
  const [server, setServer] = useState<{ need: number; positions: string[] } | null>(null);
  const partner = draft.partner;
  const pc = useLeagueLoad(
    useCallback(() => (partner ? api.getLeagueTrades(id, partner) : Promise.resolve(centre)), [id, partner, centre]),
    (d) => d.next_due_at,
    TRADES_LOAD_ERROR,
    `${id}:${partner ?? ""}`,
  );
  const data = pc.data?.ok ? pc.data : null;
  const mine = data?.you.roster?.players ?? [];
  const theirs = data?.partner?.roster.players ?? [];
  const eff = data && partner ? pruneDraft(draft, mine, theirs) : draft;
  const limits = centre.limits;
  const week = data?.week ?? centre.week;
  const need = Math.max(dropsNeeded(data?.you.roster, eff.give.length, eff.get.length), server?.need ?? 0);
  const pool = dropPool(mine, theirs, eff.give, eff.get);
  const team = centre.partners.find((p) => p.team_id === partner);
  const counter = Boolean(draft.counterOf);

  const change = (next: TradeDraft) => {
    setDraft(next);
    setServer(null);
    setError("");
  };
  const pick = (p: TradePlayer) => {
    const same = eff[side].includes(p.id);
    if (!same && atLimit(eff, side, limits.assets_per_side)) {
      setError(limitLine(limits.assets_per_side));
      return;
    }
    change(togglePlayer(eff, side, p.id, limits.assets_per_side));
  };
  const send = async () => {
    setError("");
    const action: TradeAction = counter ? "counter" : "offer";
    const out = await runner.run(
      action,
      draft.counterOf,
      eff,
      (cid) => (counter ? counterBody(cid, week, eff) : offerBody(cid, week, eff)),
      { team: team?.name ?? data?.partner?.name },
    );
    if (!out) return;
    if (out.kind === "done") {
      setSentId(out.tradeId ?? "");
      setLines(out.lines);
      return;
    }
    setError(out.message);
    if (out.kind === "refused") {
      if (out.needDrops !== undefined) setServer({ need: out.needDrops, positions: out.positions ?? [] });
      setStep(stepAfter(out, step));
      if (out.reload) pc.reload();
    }
  };

  const title = counter ? TRADES_COUNTER_TITLE : TRADES_MAKER_TITLE;
  let body;
  if (lines) {
    const sent = centre.outgoing.find((o) => o.id === sentId);
    body = <DoneNote lines={[...lines, ...(sent ? [fairText(sent)] : [])]} onDone={onClose} />;
  } else if (step === "partner" || !partner) {
    body = (
      <div className="flex flex-col gap-4" data-testid="trades-partners">
        <p className="text-sm" style={muted}>{TRADES_PARTNER_TITLE}</p>
        <Surface padding="none">
          {centre.partners.map((p) => {
            const full = p.open_between >= limits.open_per_pair;
            return (
              <ListRow
                key={p.team_id}
                avatar={<SimTeamLogo name={p.name} seat={p.team_id} size="row" />}
                title={p.name}
                subtitle={full ? `You already have ${limits.open_per_pair} open offers with this team.` : p.open_between > 0 ? `${p.open_between} open ${p.open_between === 1 ? "offer" : "offers"} between you` : undefined}
                trailing={p.is_commissioner ? <Tag label="Commissioner" tone="accent" /> : undefined}
                chevron={!full}
                onPress={full ? undefined : () => { change({ ...EMPTY_DRAFT, partner: p.team_id }); setStep("players"); }}
                ariaLabel={`${p.name}${full ? ", full" : ""}`}
                testId={`trades-partner-${p.team_id}`}
              />
            );
          })}
        </Surface>
        <Problem text={error} />
      </div>
    );
  } else if (pc.state === "loading") body = <SkeletonCard lines={4} />;
  else if (!data || !data.partner || pc.state === "error") body = <ErrorState compact message={pc.error || (pc.data && !pc.data.ok ? tradeReasonMessage(pc.data.reason, pc.data.message) : TRADES_LOAD_ERROR)} onRetry={pc.reload} />;
  else if (step === "players") {
    const list = side === "give" ? mine : theirs;
    const mineSel = mine.filter((p) => eff.give.includes(p.id));
    const theirSel = theirs.filter((p) => eff.get.includes(p.id));
    body = (
      <div className="flex flex-col gap-4" data-testid="trades-pick">
        <Surface>
          <div className="flex flex-col gap-1 text-sm" data-testid="trades-totals">
            <p><span className="font-semibold">{TRADES_YOU_SEND}:</span> {sideTotalText(mineSel)}</p>
            <p><span className="font-semibold">{TRADES_YOU_GET}:</span> {sideTotalText(theirSel)}</p>
          </div>
        </Surface>
        <PillRow ariaLabel="Roster" variant="fill" options={SIDES} active={side} onSelect={(k) => setSide(k === "get" ? "get" : "give")} />
        <Surface padding="none">
          {list.map((p) => (
            <LeaguePlayerRow
              key={p.id}
              player={leaguePlayerOf(p)}
              subtitle={playerLine(p)}
              trailing={eff[side].includes(p.id) ? <Tag label="Picked" tone="accent" /> : undefined}
              onPress={() => pick(p)}
            />
          ))}
        </Surface>
        <Problem text={error} />
        <Button fullWidth disabled={!canReview(eff)} disabledReason={TRADES_PICK_PLAYERS} onClick={() => { setError(""); setStep("review"); }}>{TRADES_NEXT}</Button>
        {counter ? null : <Button variant="ghost" onClick={() => setStep("partner")}>{TRADES_BACK}</Button>}
      </div>
    );
  } else {
    const mineSel = mine.filter((p) => eff.give.includes(p.id));
    const theirSel = theirs.filter((p) => eff.get.includes(p.id));
    const note = reviewNote(data, data.partner.team_id);
    body = (
      <div className="flex flex-col gap-4" data-testid="trades-review">
        <Players label={TRADES_YOU_SEND} players={mineSel} />
        <Players label={TRADES_YOU_GET} players={theirSel} />
        <div className="flex flex-col gap-1">
          <p className="text-sm" style={muted}>{expiresLineFor(data)}</p>
          {note ? <p className="text-sm" style={muted}>{note}</p> : null}
        </div>
        {need > 0 ? <DropPicker pool={pool} drops={eff.drops} need={need} positions={server?.positions} onChange={(next) => setDraft({ ...eff, drops: next })} /> : null}
        <Problem text={error} />
        <Button
          fullWidth
          loading={runner.busy}
          disabled={!dropsReady(eff.drops, need)}
          disabledReason={dropsDisabledReason(eff.drops, need)}
          onClick={() => void send()}
        >
          {counter ? TRADES_COUNTER_SEND_LABEL : TRADES_SEND_LABEL}
        </Button>
        <Button variant="ghost" onClick={() => setStep("players")}>{TRADES_BACK}</Button>
      </div>
    );
  }
  return <Sheet open onClose={onClose} title={title} size="lg" testId="trades-maker">{body}</Sheet>;
}

// ------------------------------------------------------------------------------------------------------------ the page

/** `showState`: the folded lists mix finished offers, so each row says how it ended; the open sections already say it in their title. An AI team says so. */
export function OfferRow({ offer, showState, onOpen }: { offer: TradeOffer; showState: boolean; onOpen: (o: TradeOffer) => void }) {
  const tag = showState ? offerTag(offer) : "";
  const team = offer.direction === "league" ? offer.from_team : offerSides(offer).other;
  const ai = offer.direction === "league" ? offer.from_team.is_ai || offer.to_team.is_ai : team.is_ai;
  return (
    <ListRow
      avatar={<SimTeamLogo name={team.name} seat={team.team_id} size="row" />}
      title={offerTitle(offer)}
      subtitle={offerRowLine(offer)}
      trailing={tag || ai ? <span className="flex items-center gap-1">{ai ? <Tag label={TRADES_AI_TAG} /> : null}{tag ? <Tag label={tag} /> : null}</span> : undefined}
      onPress={() => onOpen(offer)}
      ariaLabel={`${offerTitle(offer)}, ${offerRowLine(offer)}`}
      testId={`trade-offer-${offer.id}`}
    />
  );
}

/** The folded and open lists of offers, one section each; a tap opens the offer's sheet. */
export function TradeSectionList({ sections, onOpen }: { sections: TradeSection[]; onOpen: (o: TradeOffer) => void }) {
  return (
    <>
      {sections.map((s) =>
        s.collapsed ? (
          <ul key={s.key} className="m-0 flex list-none flex-col p-0">
            <ExpandRow title={s.title} label={s.title} value={String(s.offers.length)} testId={`trades-section-${s.key}`}>
              <div className="flex flex-col">{s.offers.map((o) => <OfferRow key={o.id} offer={o} showState={s.collapsed} onOpen={onOpen} />)}</div>
            </ExpandRow>
          </ul>
        ) : (
          <section key={s.key} className="flex flex-col gap-2" data-testid={`trades-section-${s.key}`}>
            <SectionHeading>{s.title}</SectionHeading>
            <Surface padding="none">{s.offers.map((o) => <OfferRow key={o.id} offer={o} showState={s.collapsed} onOpen={onOpen} />)}</Surface>
          </section>
        ),
      )}
    </>
  );
}

function TradesContent({ id, centre, reload }: { id: string; centre: TradeCentre; reload: () => void }) {
  const runner = useRunner(id, reload);
  const [open, setOpen] = useState<string | null>(null);
  const [maker, setMaker] = useState<TradeDraft | null>(null);
  const sections = tradeSections(centre);
  const all = [...centre.incoming, ...centre.outgoing, ...centre.waiting, ...centre.recent, ...centre.league];
  const offer = all.find((o) => o.id === open) ?? null;
  const closed = tradesClosedLine(centre);
  const paused = tradesPausedLine(centre);
  const noOffer = noOfferLine(centre);
  return (
    <>
      <div className="flex flex-col gap-1">
        <LargeTitle>{TRADES_TITLE}</LargeTitle>
        {tradeRulesShown(centre) ? <p className="text-sm" style={muted}>{tradeRulesLine(centre)}</p> : null}
      </div>
      {closed ? <Surface><p className="text-sm" role="status" data-testid="trades-closed">{closed}</p></Surface> : null}
      {paused ? <p className="text-sm" style={muted} data-testid="trades-paused">{paused}</p> : null}
      {canMakeOffer(centre) ? <Button fullWidth onClick={() => setMaker(EMPTY_DRAFT)}>{TRADES_MAKE_LABEL}</Button> : null}
      {noOffer ? <p className="text-sm" style={muted} data-testid="trades-no-offer">{noOffer}</p> : null}
      {sections.length === 0 ? <p className="text-sm" style={muted} data-testid="trades-none">{tradesNoneLine(centre)}</p> : null}
      <TradeSectionList sections={sections} onOpen={(x) => setOpen(x.id)} />
      {offer ? (
        <OfferSheet
          key={offer.id}
          offer={offer}
          centre={centre}
          runner={runner}
          onClose={() => setOpen(null)}
          onCounter={(o) => {
            setOpen(null);
            setMaker(counterDraft(o));
          }}
        />
      ) : null}
      {maker ? <MakerSheet key={maker.counterOf ?? "new"} id={id} centre={centre} runner={runner} start={maker} onClose={() => setMaker(null)} /> : null}
    </>
  );
}

/** The people-only trade page: a league the solo screens cannot show (real NFL players, a Gauntlet pool) keeps it. A league on simulated players uses the solo trades screen (SimGameTrades.tsx, hosted by SimLeagueGame.tsx). */
export function SimLeagueTradesPeople({ id }: { id: string }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueTrades(id), [id]),
    (d) => d.next_due_at,
    TRADES_LOAD_ERROR,
    id,
  );
  if (res.state === "off") return <main className="page-shell page-shell-desk"><EmptyState title="Trades are not open yet" subtitle="Trades between managers will show up here." centered /></main>;
  if (res.state === "loading") return <main className="page-shell page-shell-desk flex flex-col gap-4"><DeskGrid className="gap-4"><SkeletonCard lines={4} /><SkeletonCard lines={3} /></DeskGrid></main>;
  if (res.state === "error" || !res.data) return <main className="page-shell page-shell-desk"><ErrorState compact message={res.error || TRADES_LOAD_ERROR} onRetry={res.reload} /></main>;
  const blocked = tradesBlocked(res.data);
  if (blocked) return <main className="page-shell page-shell-desk"><EmptyState title={blocked.title} subtitle={blocked.subtitle} centered /></main>;
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <TradesContent id={id} centre={res.data} reload={res.reload} />
    </main>
  );
}
