import { SimDraftTrade } from './SimDraftTrade';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import HoldWhileClosing from './HoldWhileClosing';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import Tag from './Tag';
import { SimHomeTab } from './SimGameHome';
import { SimMyTeamSettings, SimUntouchableToggle } from './SimMyTeamSettings';
import { SimFinalView } from './SimGameRecap';
import { SimLeagueRecapEntry, leagueRecapShown } from './SimLeagueRecap';
import { SimRealCredit, SimRealWeekNote } from './SimRealWeek';
import { SimNotice, SimOpenersProvider, SimRowAccordion, createSimStyles, type SimCtx } from './SimGameParts';
import type { PickTapRef } from './PlayerOpenContext';
import { SimPlayerSheet } from './SimGamePlayers';
import { SimLeagueTab } from './SimGameLeague';
import { SimPlayersTab, SimTeamTab } from './SimGameTeam';
import { SimTradesTab } from './SimGameTrades';
import { SimBlockToggle } from './SimTradeBlock';
import { useLeagueCommand, useNow } from './SimLeagueHooks';
import { LeagueScroll } from './SimLeagueChrome';
import { SimPickSheet } from './SimPickSheet';
import { SimTeamSheet } from './SimGameTeamSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  SIM_DELTA_FRESH_MS,
  SIM_RECONCILE_MS,
  simActionFailureMessage,
  simApplyDelta,
  simSeasonText,
  simTradeSeedFor,
  type SimTradeSeed,
  type SimGame,
  type SimGameDelta,
  type SimGameGate,
  type SimGamePlayer,
  type SimGameTone,
} from '../lib/simGame';
import type { SimTab } from '../lib/simGameFlow';
import type { TradeLink } from '../lib/simFriendTrades';
import { LEAGUE_HELD_SHORT, LEAGUE_TAKE_BACK, awayTakenShortText, awayWarning, commandsClosed, gameTimeLabel, playsLabel } from '../lib/simLeagues';
import { MY_SETTINGS_LINK, hasMySettings, seatAwayLine } from '../lib/simMySettings';
import { SIM_QUEUED_CLAIMS_QUERY, useSimQueuedClaims } from '../lib/simQueuedClaims';
import { SOLO_CAPS, simCapsFrom, simLeagueGameId, type SimCaps } from '../lib/simSource';
import { useSimGameRequest } from '../lib/useSimGameRequest';

/**
 * A shared league's Home, Team and Players pages ARE the solo game's screens (SimHomeTab, SimTeamTab, SimPlayersTab and the player, team and
 * pick sheets). This host is the one thing they need from the page: a SimCtx whose game id names the league, so every read and write goes
 * through lib/simSource.ts to the league's own routes (and commands). What a league cannot do arrives as `caps`, never as a branch in a
 * screen. Web twin: web-next/src/components/SimLeagueGame.tsx.
 */
export type LeagueScreen = 'home' | 'team' | 'players' | 'league' | 'trades' | 'season' | 'draft';

/** The line that replaces Advance and Sim to: when the next game is, and whether moves are closed until then. */
export function SimLeagueClock({ caps, withNext = true }: { caps: SimCaps; /** Home says when the game plays on its own week card, so it leaves the "Next game" tag out. */ withNext?: boolean }) {
  const now = useNow();
  const common = useSimStyles();
  if (!caps.next_game_at && !caps.paused) return null;
  const closed = commandsClosed(caps.commands_close_at, now);
  const when = withNext ? gameTimeLabel(caps.next_game_at, now).replace(/^Game time /, '') : '';
  if (!caps.paused && !when && !closed) return null;
  return (
    <View style={[common.row, { flexWrap: 'wrap' }]} testID="league-clock">
      {caps.paused ? <Tag label="Paused by the commissioner" tone="caution" /> : null}
      {when ? <Tag label={`Next game: ${when}`} tone="accent" /> : null}
      {closed ? <Tag label="Moves closed until game time" tone="caution" /> : null}
    </View>
  );
}

function useSimStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createSimStyles(colors), [colors]);
}

/**
 * Two notes about being away, each with one tap that counts as being here (any move does the same; only looking at the league does not):
 * after a missed week, a calm warning that an AI GM takes the team after one more; once an AI GM runs the seat, what it does and the way back.
 */
function SimLeagueSeatNote({ id, week, caps, onBack, onSettings }: { id: string; week: number; caps: SimCaps; onBack: () => void; onSettings: () => void }) {
  const cmd = useLeagueCommand(id);
  const common = useSimStyles();
  const taken = caps.seat_mode === 'autopilot';
  const warn = taken ? null : awayWarning(caps.away);
  if (!taken && !warn) return null;
  const mine = hasMySettings(caps.my_settings) ? caps.my_settings : null;
  // This person switched the AI off for their own team, so nobody runs it: say that, not that an AI GM does.
  const heldByChoice = mine != null && !mine.ai_cover.on && !mine.ai_cover.by_commissioner;
  const back = async () => {
    const out = await cmd.run({ kind: 'check_in' }, week);
    if (out && out.kind !== 'retry') onBack();
  };
  const disabledReason = caps.closed ? 'Moves are closed until game time passes.' : undefined;
  if (taken) {
    // Already taken: one short line and a quiet way back, so the page's own content (an offer, the lineup) stays on screen.
    return (
      <Surface primary>
        <View style={common.stack} testID="ai-seat">
          <AppText style={common.small} accessibilityLiveRegion="polite">{heldByChoice ? LEAGUE_HELD_SHORT : awayTakenShortText(caps.away)}</AppText>
          <Button label={LEAGUE_TAKE_BACK} variant="secondary" size="sm" loading={cmd.busy} disabled={caps.closed} disabledReason={disabledReason} onPress={back} />
          {mine ? <Button label={MY_SETTINGS_LINK} variant="ghost" size="sm" onPress={onSettings} testID="ai-seat-settings" /> : null}
        </View>
      </Surface>
    );
  }
  return (
    <Surface primary>
      <View style={common.stack} testID="away-warning">
        {warn ? <AppText style={common.bodyStrong}>{warn.title}</AppText> : null}
        <AppText style={common.small} accessibilityLiveRegion="polite">{warn?.line}</AppText>
        <Button label={warn?.button ?? ''} loading={cmd.busy} disabled={caps.closed} disabledReason={disabledReason} onPress={back} />
      </View>
    </Surface>
  );
}

interface HostProps {
  id: string;
  screen: LeagueScreen;
  /** Opens another tab of the league (Team, Players, Trades; Home for any other). Trades may carry a partner and players to preselect. */
  onTab: (tab: SimTab, link?: TradeLink) => void;
  /** Drawn when the league is not one the solo screens can show (real NFL players, not started): today's page. */
  fallback: React.ReactNode;
  /** League-only things that sit beside the solo screen (banners, invite, commissioner tools, chat, reactions). On Home they sit under the week. */
  aside?: React.ReactNode;
  /** Home: the Trades card of the small row under the week (null or absent when the league has no trades page). */
  tradesCard?: React.ReactNode;
  /** Draw our own scrolling page (a whole screen); false when the caller already scrolls. */
  page?: boolean;
  /** The trades screen: a partner and players a link preselected (as "Trade for" does in the solo game), and the call that says they were used. */
  seed?: SimTradeSeed | null;
  onSeedUsed?: () => void;
  /** The draft room's Trade panel (screen 'draft'): whose pick it is, and the words and the way back to the pick the room draws. */
  draftTrade?: { onClock: boolean; clockLine: string | null; onGoToPick: () => void };
}

export function SimLeagueScreens({ id, screen, onTab, fallback, aside, tradesCard = null, page = false, seed = null, onSeedUsed, draftTrade }: HostProps) {
  const frame = (node: React.ReactNode) => (page ? <LeagueScroll>{node}</LeagueScroll> : <>{node}</>);
  const now = useNow();
  const gameId = useMemo(() => simLeagueGameId(id), [id]);
  const [phase, setPhase] = useState<'loading' | 'unsupported' | 'error' | 'ready'>('loading');
  const [game, setGame] = useState<SimGame | null>(null);
  const [caps, setCaps] = useState<SimCaps>(SOLO_CAPS);
  const [notice, setNotice] = useState<{ message: string; tone: SimGameTone } | null>(null);
  const [tick, setTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [sheetPlayer, setSheetPlayer] = useState<SimGamePlayer | null>(null);
  const [sheetTeam, setSheetTeam] = useState<string | null>(null);
  const [sheetPick, setSheetPick] = useState<PickTapRef | null>(null);

  const notify = useCallback((message: string, tone: SimGameTone = 'warning') => setNotice(message ? { message, tone } : null), []);
  const fetchGame = useCallback(async () => {
    try {
      const body = await api.getSimGame(gameId);
      if (body.game) {
        setGame(body.game);
        setCaps(simCapsFrom(body.capabilities));
        setPhase('ready');
      } else if (['wrong_phase', 'not_available', 'league_not_playing', 'league_not_found', 'not_member'].includes(body.reason ?? '')) {
        setPhase('unsupported');
      } else {
        setPhase('error');
      }
    } catch {
      setPhase((p) => (p === 'ready' ? p : 'error'));
      notify("Couldn't refresh your league. What you see may be out of date.", 'danger');
    }
  }, [gameId, notify]);
  useEffect(() => {
    void fetchGame();
  }, [fetchGame, attempt]);

  const deltaAt = useRef(0);
  const reconcileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (reconcileTimer.current) clearTimeout(reconcileTimer.current);
    },
    [],
  );
  const onDelta = useCallback((delta: SimGameDelta) => {
    deltaAt.current = Date.now();
    setGame((g) => (g ? simApplyDelta(g, delta) : g));
  }, []);
  const reloadGame = useCallback(async () => {
    if (Date.now() - deltaAt.current < SIM_DELTA_FRESH_MS) {
      if (reconcileTimer.current) clearTimeout(reconcileTimer.current);
      reconcileTimer.current = setTimeout(() => void fetchGame(), SIM_RECONCILE_MS);
      return;
    }
    await fetchGame();
  }, [fetchGame]);

  const onGate = useCallback(
    (gate: SimGameGate) => {
      if (gate.kind === 'blocked') notify(gate.message, 'warning');
      else if (gate.kind === 'unavailable') notify(simActionFailureMessage(null, gate), 'warning');
      else if (gate.kind === 'conflict') notify('The league changed somewhere else. We reloaded it. Try again.', 'warning');
    },
    [notify],
  );
  const call = useSimGameRequest(
    onGate,
    (message) => notify(message, 'danger'),
    () => {
      void fetchGame();
      setTick((n) => n + 1);
    },
    onDelta,
  );

  // The draft room reads the same game while the league is still drafting (a new random league whose draft lets people trade).
  const playing = game !== null && (game.status === 'in_season' || game.status === 'playoffs' || (screen === 'draft' && game.status === 'drafting'));
  const claimsId = playing ? gameId : '';
  const [claims, setClaims] = useSimQueuedClaims(useCallback((signal: AbortSignal) => api.getSimGamePlayers(claimsId, SIM_QUEUED_CLAIMS_QUERY, signal), [claimsId]), claimsId, tick);

  const ctx: SimCtx | null = useMemo(
    () =>
      game
        ? { gameId, game, caps, preview: null, call, setGame, reloadGame, notify, tick, bump: () => setTick((n) => n + 1), openPlayer: setSheetPlayer, openTeam: setSheetTeam, openPick: setSheetPick }
        : null,
    [game, gameId, caps, call, reloadGame, notify, tick],
  );

  if (phase === 'unsupported') return <>{fallback}</>;
  if (phase === 'error') return frame(<ErrorState compact message="Your league didn't load. Try again." onRetry={() => { setPhase('loading'); setAttempt((n) => n + 1); }} />);
  if (phase === 'loading' || !game || !ctx) return frame(<SkeletonCard />);
  // The season in review is the one screen that opens when the season is over; every other screen needs a season in play.
  const over = game.status === 'complete' && caps.can_review;
  if (screen === 'draft') {
    return frame(
      <SimRowAccordion>
        <SimOpenersProvider ctx={ctx}>
          <SimNotice message={notice?.message ?? ''} tone={notice?.tone} onDismiss={() => setNotice(null)} />
          {draftTrade ? <SimDraftTrade ctx={ctx} onClock={draftTrade.onClock} clockLine={draftTrade.clockLine} onGoToPick={draftTrade.onGoToPick} /> : null}
          <HoldWhileClosing>
            {sheetPlayer ? <SimPlayerSheet gameId={gameId} startYear={game.settings.start_year} seasonLabel={null} player={sheetPlayer} caps={caps} onClose={() => setSheetPlayer(null)} /> : null}
            {sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}
            {sheetTeam ? <SimTeamSheet ctx={ctx} teamId={sheetTeam} onClose={() => setSheetTeam(null)} onTrade={() => setSheetTeam(null)} /> : null}
          </HoldWhileClosing>
        </SimOpenersProvider>
      </SimRowAccordion>,
    );
  }
  // A finished real league keeps its League page: the final standings, never a dead end.
  if (screen === 'season' ? !over : screen === 'league' && game.status === 'complete' && caps.real ? false : !playing) return <>{fallback}</>;
  if (screen === 'trades' && caps.real) return <>{fallback}</>; // a real league trades with people only: the people-only page

  // Home: the team and its week come first; Trades and last week's recap are one row of two small cards (only those that exist); the rest follows.
  const recapCard = screen === 'home' && leagueRecapShown(ctx) ? <SimLeagueRecapEntry ctx={ctx} onFixLineup={() => onTab('team')} /> : null;
  const homeAfter = (
    <>
      {tradesCard || recapCard ? (
        <View style={{ flexDirection: 'row', gap: 12 }} testID="league-quick-row">
          {tradesCard ? <View style={{ flex: 1 }}>{tradesCard}</View> : null}
          {recapCard ? <View style={{ flex: 1 }}>{recapCard}</View> : null}
        </View>
      ) : null}
      {aside}
    </>
  );
  const homeLeague = { playsAt: playsLabel(caps.next_game_at, now), note: seatAwayLine(hasMySettings(caps.my_settings) ? caps.my_settings : null, commandsClosed(caps.commands_close_at, now), caps.seat_mode === 'autopilot'), after: homeAfter };

  return frame(
    <SimRowAccordion>
      <SimOpenersProvider ctx={ctx}>
        <View style={{ gap: 12 }} testID="league-game">
          <SimLeagueClock caps={caps} withNext={screen !== 'home'} />
          <SimRealWeekNote caps={caps} screen={screen === 'home' ? 'home' : screen === 'players' ? 'players' : 'other'} />
          {screen === 'season' ? null : <SimLeagueSeatNote id={id} week={game.week} caps={caps} onBack={() => { void fetchGame(); setTick((n) => n + 1); }} onSettings={() => onTab('team')} />}
          <SimNotice message={notice?.message ?? ''} tone={notice?.tone} onDismiss={() => setNotice(null)} />
          {screen === 'home' ? null : aside}
          {screen === 'home' ? <SimHomeTab ctx={ctx} setClaims={setClaims} onTab={onTab} leagueHome={homeLeague} /> : null}
          {screen === 'season' ? <SimFinalView ctx={ctx} onNewGame={() => onTab('home')} onHub={() => onTab('home')} /> : null}
          {screen === 'league' ? <SimLeagueTab ctx={ctx} /> : null}
          {screen === 'team' ? <SimTeamTab ctx={ctx} onTrade={() => onTab('trades')} /> : null}
          {screen === 'team' && hasMySettings(caps.my_settings) ? (
            <SimMyTeamSettings id={id} week={game.week} settings={caps.my_settings} closed={caps.closed} aiTrades={caps.ai_trades} onChanged={fetchGame} onFail={(message) => notify(message, 'warning')} />
          ) : null}
          {screen === 'players' ? <SimPlayersTab ctx={ctx} claims={claims} setClaims={setClaims} onTradeFor={(player) => onTab('trades', { partner: player.owner?.team_id ?? undefined, get: player.id })} /> : null}
          {screen === 'trades' ? <SimTradesTab ctx={ctx} seed={seed} onSeedUsed={onSeedUsed ?? (() => undefined)} /> : null}
          {screen === 'season' ? null : <SimRealCredit caps={caps} />}
        </View>
        <HoldWhileClosing>
          {sheetPlayer ? (
            <SimPlayerSheet
              gameId={gameId}
              startYear={game.settings.start_year}
              seasonLabel={game.dynasty ? simSeasonText(game.dynasty) : null}
              player={sheetPlayer}
              caps={caps}
              onClose={() => setSheetPlayer(null)}
              actions={
                <>
                  {game.can_trade && simTradeSeedFor(sheetPlayer, game.settings) ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      label="Add to trade"
                      onPress={() => {
                        const link = simTradeSeedFor(sheetPlayer, game.settings);
                        setSheetPlayer(null);
                        if (link) onTab('trades', { partner: link.partner || undefined, get: link.get, give: link.give });
                      }}
                    />
                  ) : null}
                  {caps.block && !sheetPlayer.untouchable ? <SimBlockToggle ctx={ctx} player={sheetPlayer} /> : null}
                  {caps.my_settings && sheetPlayer.owner?.type === 'you' ? (
                    <SimUntouchableToggle
                      id={id}
                      week={game.week}
                      player={sheetPlayer}
                      on={Boolean(sheetPlayer.untouchable)}
                      onChanged={async (on) => {
                        setSheetPlayer((p) => (p ? { ...p, untouchable: on } : p));
                        await fetchGame();
                        setTick((n) => n + 1);
                      }}
                      onFail={(message) => notify(message, 'warning')}
                    />
                  ) : null}
                </>
              }
            />
          ) : null}
        </HoldWhileClosing>
        <HoldWhileClosing>{sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}</HoldWhileClosing>
        <HoldWhileClosing>{sheetTeam ? <SimTeamSheet ctx={ctx} teamId={sheetTeam} onClose={() => setSheetTeam(null)} onTrade={(partner) => { setSheetTeam(null); onTab('trades', { partner }); }} /> : null}</HoldWhileClosing>
      </SimOpenersProvider>
    </SimRowAccordion>,
  );
}
