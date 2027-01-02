import React, { useCallback, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import ListRow from './ListRow';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import { ExpandRow } from './ExpandRow';
import { Sheet } from './Sheet';
import { LeagueScroll, NotOpen, useLeagueStyles } from './SimLeagueChrome';
import { useLeagueLoad } from './SimLeagueHooks';
import { LeaguePlayerRow } from './SimLeagueViews';
import { SimTeamLogo } from './SimTeamIdentity';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import Tag from './Tag';
import { api } from '../lib/api';
import { createSingleFlight } from '../lib/latestRequest';
import { simErrorText } from '../lib/simErrorText';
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
  type TradePlayer,
  type TradeSection,
  type TradeStep,
} from '../lib/simFriendTrades';
import { createCommandIds, LEAGUE_REFRESH_ERROR } from '../lib/simLeagues';
import { listRowDivider } from '../lib/uiPrimitives';

/**
 * The trade page of a friend league, app side: offers waiting for your answer, trades waiting for the commissioner, your open offers, then
 * league trades and your past offers folded away. One sheet opens an offer; one sheet makes an offer in three steps (who, which players,
 * review). Web twin: web-next/src/components/SimTrades.tsx. Words and rules: lib/simFriendTrades.ts.
 */
export type Runner = {
  busy: boolean;
  run: (action: TradeAction, offerId: string | null, draft: TradeDraft | null, build: (commandId: string) => object, ctx?: OutcomeContext) => Promise<TradeOutcome> | undefined;
};

/** One write at a time (a double tap sends once) and one command id per thing the person is doing, kept for a retry after a lost connection. */
export function useRunner(id: string, reload: () => void): Runner {
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());
  const [busy, setBusy] = useState(false);
  const run = useCallback<Runner['run']>(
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
        if (out.kind === 'retry') return failure ? ({ kind: 'retry', message: simErrorText(failure, out.message) } as TradeOutcome) : out;
        ids.settle(intent);
        reload();
        return out;
      }),
    [flight, ids, id, reload],
  );
  return { busy, run };
}

function Problem({ text }: { text: string }) {
  const styles = useLeagueStyles();
  return text ? <AppText style={styles.warn} accessibilityRole="alert" accessibilityLiveRegion="polite">{text}</AppText> : null;
}

function DoneNote({ lines, onDone }: { lines: string[]; onDone: () => void }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.stack} testID="trades-done">
      <View style={styles.tight} accessibilityLiveRegion="polite">
        {lines.map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}
      </View>
      <Button label={TRADES_DONE} onPress={onDone} />
    </View>
  );
}

function PlayerList({ players, trailingFor, onPressFor }: { players: TradePlayer[]; trailingFor?: (p: TradePlayer) => React.ReactNode; onPressFor?: (p: TradePlayer) => (() => void) | undefined }) {
  return (
    <Surface padding="none">
      {players.map((p, i) => (
        <LeaguePlayerRow key={p.id} player={leaguePlayerOf(p)} subtitle={playerLine(p)} action={trailingFor?.(p)} onPress={onPressFor?.(p)} divider={listRowDivider(i, players.length)} />
      ))}
    </Surface>
  );
}

function Players({ players, label }: { players: TradePlayer[]; label: string }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.tight} testID={`trades-side-${label}`}>
      <SectionHeading title={label} caption={sideTotalText(players)} />
      <PlayerList players={players} />
    </View>
  );
}

/** Who you drop: your roster after the trade. Pick exactly as many as the trade needs. */
function DropPicker({ pool, drops, need, positions, onChange }: { pool: TradePlayer[]; drops: string[]; need: number; positions?: string[]; onChange: (next: string[]) => void }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.tight} testID="trades-drops">
      <SectionHeading title={TRADES_DROP_TITLE} caption={dropsLine(need, positions)} />
      <PlayerList
        players={pool}
        trailingFor={(p) => (drops.includes(p.id) ? <Tag label="Drop" tone="caution" /> : undefined)}
        onPressFor={(p) => () => onChange(toggleDrop(drops, p.id, need))}
      />
    </View>
  );
}

// ------------------------------------------------------------------------------------------------------------ one offer

export function OfferSheet({ offer, centre, runner, onClose, onCounter }: { offer: TradeOffer; centre: TradeCentre; runner: Runner; onClose: () => void; onCounter: (offer: TradeOffer) => void }) {
  const styles = useLeagueStyles();
  const [confirm, setConfirm] = useState<TradeAction | null>(null);
  const [drops, setDrops] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<string[] | null>(null);
  const [asked, setAsked] = useState<{ need: number; positions: string[] } | null>(null);
  const sides = offerSides(offer);
  const mine = centre.you.roster?.players ?? [];
  const need = Math.max(offer.needs?.drops_needed ?? 0, asked?.need ?? 0);
  const pool = dropPool(mine, sides.get, sides.send.map((p) => p.id), sides.get.map((p) => p.id));
  const dropped = pool.filter((p) => drops.includes(p.id));
  const note = offer.direction === 'league' ? '' : reviewNote(centre, sides.other.team_id);
  const review = reviewLine(offer, centre.is_commissioner);
  const submit = async (action: TradeAction) => {
    setError('');
    const build = (cid: string) => (action === 'accept' ? acceptBody(cid, centre.week, drops) : action === 'approve' ? approveBody(cid, centre.week) : simpleBody(cid));
    const out = await runner.run(action, offer.id, null, build, { team: sides.other.name, receives: sides.get.map((p) => p.name).join(', ') });
    if (!out) return;
    if (out.kind === 'done') setLines(out.lines);
    else {
      setError(out.message);
      if (out.kind === 'refused') {
        if (out.needDrops !== undefined) setAsked({ need: out.needDrops, positions: out.positions ?? [] });
        setDrops([]);
        setConfirm(null);
      }
    }
  };

  let body;
  if (lines) body = <DoneNote lines={lines} onDone={onClose} />;
  else if (confirm) {
    const text = confirm === 'accept' ? acceptLines(offer, dropped) : summaryLines(offer);
    const label = confirm === 'accept' ? TRADES_ACCEPT_LABEL : confirm === 'approve' ? TRADES_APPROVE_LABEL : TRADES_VETO_LABEL;
    const after = confirm === 'veto' ? 'The trade is called off and nobody moves.' : confirm === 'approve' ? 'The trade goes through now.' : note || 'The trade goes through now.';
    body = (
      <View style={styles.stack} testID="trades-confirm">
        <View style={styles.tight}>
          {text.map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}
          <AppText style={styles.caption}>{after}</AppText>
        </View>
        <Problem text={error} />
        <Button label={label} variant={confirm === 'veto' ? 'danger' : 'primary'} loading={runner.busy} onPress={() => void submit(confirm)} />
        <Button label={TRADES_BACK} variant="ghost" onPress={() => setConfirm(null)} />
      </View>
    );
  } else {
    const c = offer.can;
    body = (
      <View style={styles.stack} testID="trades-offer">
        {offerSideLists(offer).map((s) => <Players key={s.title} label={s.title} players={s.players} />)}
        {offer.from_drops.length + offer.to_drops.length > 0 ? <AppText style={styles.caption}>{summaryLines(offer).filter((l) => / drops? /.test(l)).join(' ')}</AppText> : null}
        <View style={styles.tight}>
          {fairText(offer) ? <AppText style={styles.body}>{fairText(offer)}</AppText> : null}
          {review ? <AppText style={styles.caption} testID="trades-review-line">{review}</AppText> : null}
          {offer.status === 'open' ? <AppText style={styles.caption}>{expiresLine(offer)}</AppText> : null}
          {offer.closed_text ? <AppText style={styles.caption}>{offer.closed_text}</AppText> : null}
          {offer.ai?.side === 'to' && offer.ai.waiting ? <AppText style={styles.caption} testID="trades-ai-wait">{`${offer.to_team.name} is an AI team. ${aiAnswerLine(offer.ai) || 'It answers before the next game.'}`}</AppText> : null}
          {offer.ai?.side === 'to' && offer.ai.answer?.counter_note ? <AppText style={styles.caption} testID="trades-ai-counter-note">{offer.ai.answer.counter_note}</AppText> : null}
          {offer.ai?.side === 'from' && offer.ai.note ? <AppText style={styles.caption} testID="trades-ai-note">{offer.ai.note}</AppText> : null}
          {c.accept && note ? <AppText style={styles.caption}>{note}</AppText> : null}
        </View>
        {c.accept && need > 0 ? <DropPicker pool={pool} drops={drops} need={need} positions={asked?.positions ?? offer.needs?.must_drop_positions} onChange={setDrops} /> : null}
        <Problem text={error} />
        {c.accept ? <Button label={TRADES_ACCEPT_LABEL} disabled={!dropsReady(drops, need)} disabledReason={dropsDisabledReason(drops, need)} onPress={() => setConfirm('accept')} /> : null}
        {c.approve ? <Button label={TRADES_APPROVE_LABEL} onPress={() => setConfirm('approve')} /> : null}
        {c.counter ? <Button label={TRADES_COUNTER_LABEL} variant="secondary" onPress={() => onCounter(offer)} /> : null}
        {c.decline ? <Button label={TRADES_DECLINE_LABEL} variant="secondary" loading={runner.busy} onPress={() => void submit('decline')} /> : null}
        {c.cancel ? <Button label={TRADES_CANCEL_LABEL} variant="secondary" loading={runner.busy} onPress={() => void submit('cancel')} /> : null}
        {c.veto ? <Button label={TRADES_VETO_LABEL} variant="danger" onPress={() => setConfirm('veto')} /> : null}
      </View>
    );
  }
  return <Sheet open onClose={onClose} title={offerSheetTitle(offer)} size="md" testID="trades-offer-sheet">{body}</Sheet>;
}

// ----------------------------------------------------------------------------------------------------------- the maker

const SIDES = [
  { key: 'give', label: TRADES_YOU_SEND },
  { key: 'get', label: TRADES_YOU_GET },
];

function MakerSheet({ id, centre, runner, start, onClose }: { id: string; centre: TradeCentre; runner: Runner; start: TradeDraft; onClose: () => void }) {
  const styles = useLeagueStyles();
  const [draft, setDraft] = useState<TradeDraft>(start);
  const [step, setStep] = useState<TradeStep>(startStep(start));
  const [side, setSide] = useState<'give' | 'get'>('give');
  const [error, setError] = useState('');
  const [lines, setLines] = useState<string[] | null>(null);
  const [sentId, setSentId] = useState('');
  const [server, setServer] = useState<{ need: number; positions: string[] } | null>(null);
  const partner = draft.partner;
  const pc = useLeagueLoad(
    useCallback(() => (partner ? api.getLeagueTrades(id, partner) : Promise.resolve(centre)), [id, partner, centre]),
    (d) => d.next_due_at,
    TRADES_LOAD_ERROR,
    `${id}:${partner ?? ''}`,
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
    setError('');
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
    setError('');
    const action: TradeAction = counter ? 'counter' : 'offer';
    const out = await runner.run(
      action,
      draft.counterOf,
      eff,
      (cid) => (counter ? counterBody(cid, week, eff) : offerBody(cid, week, eff)),
      { team: team?.name ?? data?.partner?.name },
    );
    if (!out) return;
    if (out.kind === 'done') {
      setSentId(out.tradeId ?? '');
      setLines(out.lines);
      return;
    }
    setError(out.message);
    if (out.kind === 'refused') {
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
  } else if (step === 'partner' || !partner) {
    body = (
      <View style={styles.stack} testID="trades-partners">
        <AppText style={styles.body}>{TRADES_PARTNER_TITLE}</AppText>
        <Surface padding="none">
          {centre.partners.map((p, i) => {
            const full = p.open_between >= limits.open_per_pair;
            return (
              <ListRow
                key={p.team_id}
                avatar={<SimTeamLogo name={p.name} seat={p.team_id} size="row" />}
                title={p.name}
                subtitle={full ? `You already have ${limits.open_per_pair} open offers with this team.` : p.open_between > 0 ? `${p.open_between} open ${p.open_between === 1 ? 'offer' : 'offers'} between you` : undefined}
                trailing={p.is_commissioner ? <Tag label="Commissioner" tone="accent" /> : undefined}
                chevron={!full}
                onPress={full ? undefined : () => { change({ ...EMPTY_DRAFT, partner: p.team_id }); setStep('players'); }}
                accessibilityLabel={`${p.name}${full ? ', full' : ''}`}
                divider={listRowDivider(i, centre.partners.length)}
                testID={`trades-partner-${p.team_id}`}
              />
            );
          })}
        </Surface>
        <Problem text={error} />
      </View>
    );
  } else if (pc.state === 'loading') body = <SkeletonCard />;
  else if (!data || !data.partner || pc.state === 'error') body = <ErrorState compact message={pc.error || (pc.data && !pc.data.ok ? tradeReasonMessage(pc.data.reason, pc.data.message) : TRADES_LOAD_ERROR)} onRetry={pc.reload} />;
  else if (step === 'players') {
    const list = side === 'give' ? mine : theirs;
    const mineSel = mine.filter((p) => eff.give.includes(p.id));
    const theirSel = theirs.filter((p) => eff.get.includes(p.id));
    body = (
      <View style={styles.stack} testID="trades-pick">
        <Surface>
          <View style={styles.tight} testID="trades-totals">
            <AppText style={styles.body}>{TRADES_YOU_SEND}: {sideTotalText(mineSel)}</AppText>
            <AppText style={styles.body}>{TRADES_YOU_GET}: {sideTotalText(theirSel)}</AppText>
          </View>
        </Surface>
        <SegmentedTabBar<string> options={SIDES} active={side} onChange={(k) => setSide(k === 'get' ? 'get' : 'give')} />
        <PlayerList players={list} trailingFor={(p) => (eff[side].includes(p.id) ? <Tag label="Picked" tone="accent" /> : undefined)} onPressFor={(p) => () => pick(p)} />
        <Problem text={error} />
        <Button label={TRADES_NEXT} disabled={!canReview(eff)} disabledReason={TRADES_PICK_PLAYERS} onPress={() => { setError(''); setStep('review'); }} />
        {counter ? null : <Button label={TRADES_BACK} variant="ghost" onPress={() => setStep('partner')} />}
      </View>
    );
  } else {
    const mineSel = mine.filter((p) => eff.give.includes(p.id));
    const theirSel = theirs.filter((p) => eff.get.includes(p.id));
    const note = reviewNote(data, data.partner.team_id);
    body = (
      <View style={styles.stack} testID="trades-review">
        <Players label={TRADES_YOU_SEND} players={mineSel} />
        <Players label={TRADES_YOU_GET} players={theirSel} />
        <View style={styles.tight}>
          <AppText style={styles.caption}>{expiresLineFor(data)}</AppText>
          {note ? <AppText style={styles.caption}>{note}</AppText> : null}
        </View>
        {need > 0 ? <DropPicker pool={pool} drops={eff.drops} need={need} positions={server?.positions} onChange={(next) => setDraft({ ...eff, drops: next })} /> : null}
        <Problem text={error} />
        <Button label={counter ? TRADES_COUNTER_SEND_LABEL : TRADES_SEND_LABEL} loading={runner.busy} disabled={!dropsReady(eff.drops, need)} disabledReason={dropsDisabledReason(eff.drops, need)} onPress={() => void send()} />
        <Button label={TRADES_BACK} variant="ghost" onPress={() => setStep('players')} />
      </View>
    );
  }
  return <Sheet open onClose={onClose} title={title} size="lg" testID="trades-maker">{body}</Sheet>;
}

// ------------------------------------------------------------------------------------------------------------ the page

/** `showState`: the folded lists mix finished offers, so each row says how it ended; the open sections already say it in their title. An AI team says so. */
export function OfferRow({ offer, showState, onOpen, divider }: { offer: TradeOffer; showState: boolean; onOpen: (o: TradeOffer) => void; divider: boolean }) {
  const styles = useLeagueStyles();
  const tag = showState ? offerTag(offer) : '';
  const team = offer.direction === 'league' ? offer.from_team : offerSides(offer).other;
  const ai = offer.direction === 'league' ? offer.from_team.is_ai || offer.to_team.is_ai : team.is_ai;
  return (
    <ListRow
      avatar={<SimTeamLogo name={team.name} seat={team.team_id} size="row" />}
      title={offerTitle(offer)}
      subtitle={offerRowLine(offer)}
      trailing={tag || ai ? <View style={styles.row}>{ai ? <Tag label={TRADES_AI_TAG} /> : null}{tag ? <Tag label={tag} /> : null}</View> : undefined}
      onPress={() => onOpen(offer)}
      accessibilityLabel={`${offerTitle(offer)}, ${offerRowLine(offer)}`}
      divider={divider}
      testID={`trade-offer-${offer.id}`}
    />
  );
}

function OfferRows({ offers, showState = false, onOpen }: { offers: TradeOffer[]; showState?: boolean; onOpen: (o: TradeOffer) => void }) {
  return <>{offers.map((o, i) => <OfferRow key={o.id} offer={o} showState={showState} onOpen={onOpen} divider={listRowDivider(i, offers.length)} />)}</>;
}

/** The folded and open lists of offers, one section each; a tap opens the offer's sheet. */
export function TradeSectionList({ sections, onOpen }: { sections: TradeSection[]; onOpen: (o: TradeOffer) => void }) {
  const styles = useLeagueStyles();
  return (
    <>
      {sections.map((s) =>
        s.collapsed ? (
          <ExpandRow key={s.key} title={s.title} label={s.title} value={String(s.offers.length)} testID={`trades-section-${s.key}`}>
            <OfferRows offers={s.offers} showState onOpen={onOpen} />
          </ExpandRow>
        ) : (
          <View key={s.key} style={styles.tight} testID={`trades-section-${s.key}`}>
            <SectionHeading title={s.title} />
            <Surface padding="none"><OfferRows offers={s.offers} onOpen={onOpen} /></Surface>
          </View>
        ),
      )}
    </>
  );
}

function TradesContent({ id, centre, reload }: { id: string; centre: TradeCentre; reload: () => void }) {
  const styles = useLeagueStyles();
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
      <View style={styles.tight}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{TRADES_TITLE}</AppText>
        {tradeRulesShown(centre) ? <AppText style={styles.body}>{tradeRulesLine(centre)}</AppText> : null}
      </View>
      {closed ? <Surface><AppText style={styles.body} accessibilityLiveRegion="polite" testID="trades-closed">{closed}</AppText></Surface> : null}
      {paused ? <AppText style={styles.caption} testID="trades-paused">{paused}</AppText> : null}
      {canMakeOffer(centre) ? <Button label={TRADES_MAKE_LABEL} onPress={() => setMaker(EMPTY_DRAFT)} /> : null}
      {noOffer ? <AppText style={styles.caption} testID="trades-no-offer">{noOffer}</AppText> : null}
      {sections.length === 0 ? <AppText style={styles.body} testID="trades-none">{tradesNoneLine(centre)}</AppText> : null}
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
      {maker ? <MakerSheet key={maker.counterOf ?? 'new'} id={id} centre={centre} runner={runner} start={maker} onClose={() => setMaker(null)} /> : null}
    </>
  );
}

/** The people-only trade page: a league the solo screens cannot show (real NFL players, a Gauntlet pool) keeps it. A league on simulated players uses the solo trades screen (SimGameTrades.tsx, hosted by SimLeagueGame.tsx). */
export function SimLeagueTradesPeopleView({ id }: { id: string }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueTrades(id), [id]),
    (d) => d.next_due_at,
    TRADES_LOAD_ERROR,
    id,
  );
  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || TRADES_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  const blocked = tradesBlocked(res.data);
  if (blocked) return <LeagueScroll><EmptyState title={blocked.title} subtitle={blocked.subtitle} /></LeagueScroll>;
  return (
    <LeagueScroll onRefresh={res.reload}>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <TradesContent id={id} centre={res.data} reload={res.reload} />
    </LeagueScroll>
  );
}
