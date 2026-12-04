import React, { useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import FadeInView from './FadeInView';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import { SkeletonCard } from './Skeleton';
import { MotionIn } from './Motion';
import { SimTeamIdentity } from './SimTeamIdentity';
import SimGlyph from './SimGlyph';
import { TapForWhyOff } from './TapForWhy';
import { SimBlockView } from './SimTradeBlock';
import SimTeamCard from './SimTeamCard';
import { useSimPicks } from './SimGameDynastyParts';
import { SimPlayerLine, SimPopIn, SimSideLabel, SimTeamOpenContext, createSimStyles, type SimCtx } from './SimGameParts';
import { PlayerBadge } from './PlayerBadge';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simGroupByPosition, simTradeFit, type SimAssetGroup } from '../lib/simLayout';
import SimTradeWarning from './SimTradeWarning';
import { simListStats } from '../lib/simDraft';
import { simTeamsByPower } from '../lib/simLeagueRosters';
import { simGroupsToSheetItems } from '../lib/simTradeSheet';
import { useSimLeagueRosters } from '../lib/useSimLeagueRosters';
import { SimPlayerSheet } from './SimGamePlayers';
import { selectedItems } from '../lib/tradeSheetPicker';
import TradePickerSheet from './TradePickerSheet';
import TradeScale from './TradeScale';
import TradeCompactCard, { TradeAssetCard, type TradeCardAsset } from './TradeCompactCard';
import { simAcceptanceMeter, simScaleAsset } from '../lib/tradeScale';
import {
  SIM_TRADE_EMPTY,
  simIsPick,
  simIsPickId,
  simPickLabelText,
  simPicksOf,
  simHeadshotId,
  simPositionsFor,
  simGameReasonMessage,
  type SimTradeSeed,
  simTradeMaxPerSide,
  simTradableIn,
  simSingletonWarnings,
  simSingletonRuleOn,
  simSingletonMessage,
  SIM_KD_LOCKED_NOTE,
  simTradeClosedReason,
  simCounterDeltaLine,
  simTradeKey,
  simTradePayload,
  simTradeReducer,
  type SimGamePlayer,
  type SimInboxItem,
  type SimPickAsset,
  type SimTradeAsset,
  type SimTradeVerdict,
  simKeepResolved,
  simWithout,
  type SimResolvedOffer,
} from '../lib/simGame';
import type { ThemeColors } from '../theme';
import { playerSurname } from '../lib/playerNameDisplay';
import { Collapse, PresenceList, PresenceSwap } from './Presence';
import TradeResolvedRow from './TradeResolvedRow';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

import { FS } from '../theme';
/** "Scout" button for the partner list: opens the team's scouting sheet without picking it as the partner. */
function ScoutButton({ teamId, name }: { teamId: string; name: string }) {
  const { colors } = useThemeMode();
  const open = useContext(SimTeamOpenContext);
  if (!open) return null;
  return (
    <Pressable onPress={() => open(teamId)} accessibilityRole="button" accessibilityLabel={`Scout ${name}`} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SimGlyph name="team" color={colors.accent} size={13} />
      <AppText style={{ fontSize: FS.label, fontWeight: '800', color: colors.accent }}>Scout</AppText>
    </Pressable>
  );
}

/** A sim player or pick as the shared trade card asset (avatar, name + position, "KC · Proj 14.2"; a pick gets the round pick avatar). */
function tradeAsset(p: SimTradeAsset): TradeCardAsset {
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? p.id : undefined };
}

/** Players and picks in an offer: the same shared asset cards the scale and the trade card use, never a bespoke row. */
function PlayerList({ players }: { players: SimTradeAsset[] }) {
  return (
    <View>
      {players.map((p) => (
        <TradeAssetCard key={p.id} asset={tradeAsset(p)} mode="sim" />
      ))}
    </View>
  );
}

/** How long an answered offer stays as its "Trade done" / "Declined" row before it collapses away. */
const SIM_RESOLVED_LINGER_MS = 2000;

/** AI-proposed offers: accept or decline. They expire when the week advances. */
function Inbox({ ctx }: { ctx: SimCtx }) {
  const { gameId, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [items, setItems] = useState<SimInboxItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Answered offers stay in the list a beat so the card can collapse into a "Trade done" / "Declined" row (motion audit).
  const [resolved, setResolved] = useState<Record<string, SimResolvedOffer<SimInboxItem>>>({});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);
  function settleOffer(item: SimInboxItem, kind: 'accepted' | 'declined', index: number) {
    setResolved((prev) => ({ ...prev, [item.id]: { item, kind, index } }));
    timers.current.push(
      setTimeout(() => {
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
        if (!cancelled) setItems(body.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, attempt]);

  async function respond(item: SimInboxItem, action: 'accept' | 'decline') {
    setBusyId(item.id);
    const at = Math.max(0, (items ?? []).findIndex((i) => i.id === item.id));
    if (action === 'decline') {
      setItems((prev) => (prev ? simWithout(prev, item.id) : prev)); // optimistic: a decline cannot fail the rules
      settleOffer(item, 'declined', at);
    }
    const body = await call(() => api.respondSimInbox(gameId, item.id, action));
    setBusyId(null);
    if (body) {
      if (action === 'accept') settleOffer(item, body.executed ? 'accepted' : 'declined', at);
      setItems(body.items ?? []);
      ctx.notify(action === 'accept' && body.executed ? `Trade done with ${item.from.name}.` : `Declined ${item.from.name}'s offer.`, action === 'accept' ? 'success' : 'muted');
      ctx.bump();
      void ctx.reloadGame();
    } else {
      unsettleOffer(item.id);
      // offer_invalid and friends: refresh the list so the stale card goes away.
      api
        .getSimInbox(gameId)
        .then((b) => setItems(b.items ?? []))
        .catch(() => {});
    }
  }

  if (failed) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.inbox}
        message="Check your connection and try again."
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!items) return <SkeletonCard rows={4} />;
  const shown = simKeepResolved(items, resolved);
  if (shown.length === 0) {
    return <EmptyState icon="mail-outline" title="No offers right now" subtitle="AI managers send at most a few offers a week. They show up here and expire when you advance." />;
  }
  return (
    <View style={common.stack} accessibilityLabel="Trade offers">
      <PresenceList
        items={shown}
        getKey={(item) => item.id}
        render={(item, index) => (
          <MotionIn index={index} count={shown.length}><OfferCard item={item} defaultOpen={index === 0} busy={busyId === item.id} canTrade={Boolean(ctx.game.can_trade)} resolved={resolved[item.id]?.kind ?? null} onRespond={respond} /></MotionIn>
        )}
      />
    </View>
  );
}

/** One AI offer as a compact card: who, what moves and when it expires; tap to expand the players and the Accept / Decline buttons. */
function OfferCard({ item, defaultOpen, busy, canTrade, resolved, onRespond }: { item: SimInboxItem; defaultOpen: boolean; busy: boolean; canTrade: boolean; resolved: 'accepted' | 'declined' | null; onRespond: (item: SimInboxItem, action: 'accept' | 'decline') => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const names = (list: SimTradeAsset[]) => list.map((p) => (simIsPick(p) ? simPickLabelText(p) : playerSurname(p.name))).join(', ');
  return (
    <FadeInView>
      <PresenceSwap swapKey={resolved ?? 'open'}>
      {resolved ? (
        <AccentCard accent={resolved === 'accepted' ? colors.success : colors.glassBorder} compact>
          <TradeResolvedRow kind={resolved} label={resolved === 'accepted' ? `Trade done with ${item.from.name}` : `Declined ${item.from.name}'s offer`} />
        </AccentCard>
      ) : (
      <AccentCard accent={colors.accent} compact>
        <Pressable
          onPress={() => setOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`Offer from ${item.from.name}`}
          style={{ minHeight: 44, gap: 4, justifyContent: 'center' }}
        >
          <View style={common.rowBetween}>
            <View style={[common.row, { flex: 1, minWidth: 0 }]}>
              <SimTeamIdentity name={item.from.name} size='chip' />
            </View>
            <View style={common.row}>
              {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
              <ToneBadge label={`Wk ${item.expires_week}`} color={colors.warning} size="xs" />
              <AppText style={common.muted} accessibilityElementsHidden>
                {open ? '\u2212' : '+'}
              </AppText>
            </View>
          </View>
          <AppText style={common.small}>
            <AppText style={{ fontWeight: '800', color: colors.textTertiary, fontSize: FS.label }}>Give</AppText> {names(item.you_give)}{' \u00b7 '}
            <AppText style={{ fontWeight: '800', color: colors.success, fontSize: FS.label }}>Get</AppText> {names(item.you_get)}
          </AppText>
        </Pressable>
        <Collapse open={open}>
          <View style={common.stack}>
            {item.message ? <AppText style={common.small}>{item.message}</AppText> : null}
            <View>
              <SimSideLabel side="give" />
              <PlayerList players={item.you_give} />
            </View>
            <View>
              <SimSideLabel side="get" />
              <PlayerList players={item.you_get} />
            </View>
            <View style={[common.row, { gap: 8 }]}>
              <View style={{ flex: 1 }}><Button size="sm" label="Accept" loading={busy} disabled={!canTrade} onPress={() => onRespond(item, 'accept')} /></View>
              <View style={{ flex: 1 }}><Button size="sm" variant="secondary" label="Decline" disabled={busy} onPress={() => onRespond(item, 'decline')} /></View>
            </View>
          </View>
        </Collapse>
      </AccentCard>
      )}
      </PresenceSwap>
    </FadeInView>
  );
}

/**
 * The sim verdict under the scale: their reason in one plain line and, when they would counter, their counter as the
 * shared trade card (what moves, roster-after as the small meta line, the explanation behind "Show details"). Their
 * decision itself is the scale's meter and "Take their counter" is the scale's primary action, so there is no second
 * meter, orphan pill or button here. Twin of web VerdictCard.
 */
function VerdictCard({ verdict }: { verdict: SimTradeVerdict }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const chips = (verdict.chips ?? []).join(' \u00b7 ');
  const delta = simCounterDeltaLine(verdict.counter_delta);
  return (
    <SimPopIn>
      <View testID="trade-verdict" style={common.stack} accessibilityLiveRegion="polite">
        <AppText style={common.body}>
          {verdict.reason}
          {chips ? <AppText style={[common.muted, { fontWeight: '800', textTransform: 'uppercase' }]}>{`  ${chips}`}</AppText> : null}
        </AppText>
        {verdict.decision === 'counter' && verdict.counter ? (
          <TradeCompactCard
            title="Their counter"
            mode="sim"
            meter={null}
            give={verdict.counter.give.map(tradeAsset)}
            get={verdict.counter.get.map(tradeAsset)}
            meta={delta ? [delta] : []}
            testID="counter-card"
          >
            {verdict.counter_note ? <AppText style={common.body} testID="counter-note">{verdict.counter_note}</AppText> : null}
          </TradeCompactCard>
        ) : null}
      </View>
    </SimPopIn>
  );
}

/** Build an offer to any AI team, preview the (deterministic) verdict, then send it. */
function Builder({ ctx, seed, onSeedUsed }: { ctx: SimCtx; seed: SimTradeSeed | null; onSeedUsed: () => void }) {
  const { gameId, game, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [draft, dispatch] = useReducer(simTradeReducer, SIM_TRADE_EMPTY);
  const [teamsAttempt, setTeamsAttempt] = useState(0);
  // A failed roster load must not leave the builder silently empty ("nothing to trade").
  const [rosterFailed, setRosterFailed] = useState(false);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  const [partnerLoaded, setPartnerLoaded] = useState<{ partner: string; players: SimGamePlayer[] } | null>(null);
  const [mine, setMine] = useState<SimGamePlayer[]>([]);
  // The verdict is stored with the offer it answers, so a changed offer
  // never shows the old verdict.
  const [verdictFor, setVerdictFor] = useState<{ key: string; verdict: SimTradeVerdict | null } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sheetSide, setSheetSide] = useState<'give' | 'get' | null>(null);
  const [viewing, setViewing] = useState<SimGamePlayer | null>(null);
  const closed = simTradeClosedReason(game);
  const teamId = game.you?.team_id;
  const maxPerSide = simTradeMaxPerSide(game.settings);
  const picks = useSimPicks(ctx);

  // Every partner's record, top assets, needs and depth from one request (the shared team card's data).
  const rosters = useSimLeagueRosters(gameId, ctx.tick, teamsAttempt);
  const teams = useMemo(() => (rosters.status === 'ready' ? rosters.teams.filter((t) => !t.is_you) : null), [rosters]);
  const teamsFailed = rosters.status === 'error' ? (rosters.message ?? 'Check your connection and try again.') : null;

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, teamId)
      .then((b) => {
        if (cancelled) return;
        setMine([...(b.players ?? []), ...(b.ir ?? []), ...(b.taxi ?? [])]);
        setRosterFailed(false);
      })
      .catch(() => {
        if (!cancelled) setRosterFailed(true);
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
        setRosterFailed(false);
      })
      .catch(() => {
        if (!cancelled) setRosterFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, draft.partner, ctx.tick, rosterAttempt]);
  const partnerRoster = partnerLoaded && partnerLoaded.partner === draft.partner ? partnerLoaded.players : [];

  // "Trade for him" from the Players tab: preselect the partner and the player.
  useEffect(() => {
    if (!seed) return;
    dispatch({ type: 'seed', seed, max: maxPerSide });
    onSeedUsed();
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
      setPreviewing(true);
      const body = await call(() => api.previewSimTrade(gameId, payload));
      if (!cancelled) {
        setPreviewing(false);
        setVerdictFor({ key, verdict: body?.verdict ?? null });
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
    // The key stands in for the draft contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, closed, gameId, singletonMessage]);

  async function send(offer: { partner: string; give: string[]; get: string[] }) {
    setSending(true);
    const body = await call(() => api.sendSimTrade(gameId, offer));
    setSending(false);
    if (!body) return;
    if (body.executed) {
      ctx.notify('Trade done. The players are on their new rosters.', 'success');
      dispatch({ type: 'clear' });
      ctx.bump();
      void ctx.reloadGame();
    } else if (body.verdict) {
      setVerdictFor({ key, verdict: body.verdict });
    }
  }

  const partner = teams?.find((t) => t.team_id === draft.partner) ?? null;
  const teamOptions = useMemo(() => simTeamsByPower(teams ?? []), [teams]);

  if (closed) {
    return <EmptyState icon="lock-closed-outline" title="Trades are closed" subtitle={closed} />;
  }
  if (teamsFailed) {
    return <ErrorState title={SIM_LOAD_ERROR.teams} message={teamsFailed} onRetry={() => {
          setTeamsAttempt((n) => n + 1);
        }} />;
  }
  if (rosterFailed) {
    return <ErrorState title={SIM_LOAD_ERROR.roster} message="Check your connection and try again." onRetry={() => setRosterAttempt((n) => n + 1)} />;
  }
  if (!teams) return <SkeletonCard rows={4} />;
  if (teams.length === 0) return <EmptyState icon="people-outline" title="No teams to trade with" subtitle="This league has no other teams to trade with right now." />;

  // Picks ride in the same id-based draft as players; they take no roster spot.
  const myPicks = simPicksOf(picks, teamId);
  const theirPicks = simPicksOf(picks, partner?.team_id);
  const giveSelected: SimTradeAsset[] = [...mine, ...myPicks].filter((p) => draft.give.includes(p.id));
  const getSelected: SimTradeAsset[] = [...partnerRoster, ...theirPicks].filter((p) => draft.get.includes(p.id));
  const soft = (game.settings.limit_v ?? 0) >= 1; // the soft roster limit: over the limit only blocks adding players
  // Only the active roster counts toward the limit: IR and taxi players neither fill a spot nor free one when traded away.
  const fit = simTradeFit(mine.filter((p) => (p.squad ?? "roster") === "roster").length, game.settings.roster_limit, giveSelected.filter((p) => !simIsPick(p) && (p.squad ?? "roster") === "roster").length, getSelected.filter((p) => !simIsPick(p)).length, soft);
  // The picker's groups: players by position, then a Picks group; the same shape feeds the page summaries.
  const groupsFor = (players: SimGamePlayer[], pickList: SimPickAsset[]): SimAssetGroup<SimTradeAsset>[] => {
    const groups: SimAssetGroup<SimTradeAsset>[] = simGroupByPosition(players.filter((p) => simTradableIn(game.settings, p.pos)), simPositionsFor(game.settings.slots));
    if (pickList.length > 0) groups.push({ key: 'PICK', label: 'Picks', kind: 'pick', items: pickList });
    return groups;
  };
  const describePick = (p: SimTradeAsset) => {
    const pick = p as SimPickAsset;
    return { label: `${simPickLabelText(pick)}${pick.own === false ? ` via ${pick.orig_team_name}` : ""}`, detail: null, round: pick.round, group: `${pick.season_label || pick.season} picks` };
  };
  const toItems = (groups: SimAssetGroup<SimTradeAsset>[]) => simGroupsToSheetItems(groups, simHeadshotId, describePick);
  const sheetItems = sheetSide ? toItems(groupsFor(sheetSide === 'give' ? mine : partnerRoster, sheetSide === 'give' ? myPicks : theirPicks)) : [];
  const toScaleAsset = (asset: SimTradeAsset): TradeCardAsset => {
    const a = simScaleAsset(asset);
    return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? asset.id : undefined, onPress: a.source ? () => setViewing(a.source!) : undefined };
  };

  return (
    <View style={common.stack}>
      <View style={common.tight} accessibilityLabel="Trade partner">
        <SectionHeading title="Partner" caption={partner ? undefined : 'Pick a team to trade with.'} />
        {partner ? (
          <>
            <SimTeamCard team={partner} selected />
            <View style={common.rowBetween}>
              <Button label="Change partner" variant="secondary" onPress={() => dispatch({ type: 'partner', teamId: '' })} />
              <ScoutButton teamId={partner.team_id} name={partner.name} />
            </View>
          </>
        ) : (
          <View style={common.stack} accessibilityLabel="Teams">
            {teamOptions.map((team) => (
              <SimTeamCard key={team.team_id} team={team} dense openLabel={`Trade with ${team.name}`} onOpen={(id) => dispatch({ type: 'partner', teamId: id })} />
            ))}
          </View>
        )}
      </View>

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
            addHint={{ give: picks?.you?.length ? 'Players or picks from your team' : 'From your roster', get: `From ${partner.name}` }}
            onAdd={(side) => setSheetSide(side)}
            onRemove={(side, assetKey) => dispatch({ type: 'toggle', side, id: assetKey, max: maxPerSide })}
            footer={
              <AppText style={[common.muted, fit.blocked || (fit.over && !soft) ? { color: colors.danger } : null]} testID="trade-fit">
                Your roster after: {fit.after}/{game.settings.roster_limit}
                {fit.blocked ? ': roster is full, so cut or trade someone first to add players' : fit.over ? (soft ? ` (over by ${fit.over})` : ` (cut ${fit.over} after the trade)`) : fit.room ? ` (${fit.room} open)` : ''}
              </AppText>
            }
            verdict={
              <View accessibilityLiveRegion="polite" style={common.stack}>
                {singletonMessage ? <SimTradeWarning message={singletonMessage} /> : null}
                {(game.settings.kd_v ?? 0) < 1 ? <AppText style={common.muted} testID="trade-kd-locked">{SIM_KD_LOCKED_NOTE}</AppText> : null}
                {previewing && !verdict && !singletonMessage ? <SkeletonCard rows={2} /> : null}
                {verdict && !singletonMessage ? (
                  <VerdictCard key={`${key}-${verdict.decision}`} verdict={verdict} />
                ) : null}
              </View>
            }
            onSend={
              verdict?.decision === 'accept'
                ? () => {
                    const payload = simTradePayload(draft);
                    if (payload) void send(payload);
                  }
                : verdict?.decision === 'counter' && verdict.counter && draft.partner
                  ? () => void send({ partner: draft.partner as string, give: verdict.counter!.give.map((p) => p.id), get: verdict.counter!.get.map((p) => p.id) })
                  : undefined
            }
            sendLabel={verdict?.decision === 'counter' ? 'Take their counter' : undefined}
            canSend={!fit.blocked && !singletonMessage}
            sending={sending}
          />
        </>
      ) : null}

      {partner && sheetSide ? (
        <TradePickerSheet
          key={sheetSide}
          title={sheetSide === 'give' ? 'You send' : 'You receive'}
          subtitle={sheetSide === 'give' ? 'From your team' : `From ${partner.name}`}
          tone={sheetSide === 'give' ? 'danger' : 'success'}
          items={sheetItems}
          initialSelected={(sheetSide === 'give' ? draft.give : draft.get).map((id) => `${simIsPickId(id) ? 'pick' : 'player'}:${id}`)}
          max={maxPerSide}
          onApply={(keys) => {
            dispatch({ type: 'set', side: sheetSide, ids: selectedItems(sheetItems, keys).map((i) => i.id), max: maxPerSide });
            setSheetSide(null);
          }}
          onClose={() => setSheetSide(null)}
          hidden={viewing !== null}
          flexFilter={game.settings.slots.includes('FLEX')}
          renderPlayerRow={(item, { on, blocked, toggle }) => {
            const player = item.ref as SimGamePlayer;
            return (
              <SimPlayerLine
                player={player}
                week={game.week}
                stats={simListStats(player, { adp: false })}
                selected={on}
                onOpen={setViewing}
                trailing={
                  <Pressable
                    onPress={toggle}
                    disabled={blocked}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: blocked }}
                    accessibilityLabel={`${on ? 'Remove' : 'Add'} ${player.name}`}
                    hitSlop={6}
                    style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: on ? colors.accent : colors.borderStrong, backgroundColor: on ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: blocked ? 0.45 : 1 }}
                  >
                    {on ? <Ionicons name="checkmark" size={18} color={colors.onAccent} /> : null}
                  </Pressable>
                }
              />
            );
          }}
        />
      ) : null}
      {viewing ? (
        <SimPlayerSheet
          gameId={gameId}
          startYear={game.settings.start_year}
          player={viewing}
          onClose={() => setViewing(null)}
          actions={<Button size="sm" variant="ghost" label="‹ Back to picker" onPress={() => setViewing(null)} />}
        />
      ) : null}
    </View>
  );
}

/** Trades tab: your inbox of AI offers and the offer builder. */
export function SimTradesTab({ ctx, seed, onSeedUsed }: { ctx: SimCtx; seed: SimTradeSeed | null; onSeedUsed: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [mode, setMode] = useState<'inbox' | 'build' | 'block'>(seed ? 'build' : 'inbox');
  // "Make an offer" from the block view seeds the builder locally (partner + the asset asked for).
  const [blockSeed, setBlockSeed] = useState<SimTradeSeed | null>(null);
  const hasBlock = (ctx.game.settings.block_v ?? 0) >= 1;
  const offers = ctx.game.pending?.inbox ?? 0;
  const [prevSeed, setPrevSeed] = useState(seed);
  if (seed && seed !== prevSeed) {
    setPrevSeed(seed);
    setMode('build');
  }
  return (
    <TapForWhyOff>
    <View style={common.stack}>
      <SegmentedTabBar<'inbox' | 'build' | 'block'>
        options={[
          { key: 'inbox', label: `Inbox${offers ? ` ${offers}` : ''}`, glyph: 'inbox' },
          { key: 'build', label: 'Make an offer', glyph: 'build' },
          ...(hasBlock ? [{ key: 'block' as const, label: 'My block', glyph: 'mine' as const }] : []),
        ]}
        active={mode}
        onChange={setMode}
      />
      {!ctx.game.can_trade && mode === 'inbox' ? <AppText style={common.muted}>{simTradeClosedReason(ctx.game)}</AppText> : null}
      {mode === 'inbox' ? (
        <Inbox ctx={ctx} />
      ) : mode === 'block' ? (
        <SimBlockView
          ctx={ctx}
          onMakeOffer={(partner, get) => {
            setBlockSeed({ partner, get });
            setMode('build');
          }}
        />
      ) : (
        <Builder
          ctx={ctx}
          seed={blockSeed ?? seed}
          onSeedUsed={() => {
            setBlockSeed(null);
            onSeedUsed();
          }}
        />
      )}
    </View>
    </TapForWhyOff>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textTertiary },
  });
}
