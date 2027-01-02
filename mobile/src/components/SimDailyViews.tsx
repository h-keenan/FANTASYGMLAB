import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { useRequireUsername } from '../context/UsernameGateContext';
import ListRow from './ListRow';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import SegmentedControl from './SegmentedControl';
import { Sheet } from './Sheet';
import { SkeletonCard } from './Skeleton';
import { SimPersonLogo } from './SimTeamIdentity';
import Surface from './GlassCard';
import Tag from './Tag';
import { LeagueScroll, ReportReasonChips, useLeagueStyles } from './SimLeagueChrome';
import { useLeagueLoad, useNow } from './SimLeagueHooks';
import { MoveChip, RankBar, RankShield } from './SimRankParts';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { api } from '../lib/api';
import { simErrorText } from '../lib/simErrorText';
import { useLatestGate } from '../lib/useLatestGate';
import { REPORT_DONE, isLeaguesOff } from '../lib/simLeagues';
import { moveLine } from '../lib/simLeagueRanks';
import {
  DAILY_ABANDONED_NOTE,
  DAILY_ABANDONED_TITLE,
  DAILY_BOARDS,
  DAILY_BOARD_BUTTON,
  DAILY_BOARD_EMPTY,
  DAILY_BOARD_LOAD_ERROR,
  DAILY_BOARD_MORE_ERROR,
  DAILY_BOARD_PAGE_SIZE,
  DAILY_BOARD_PEOPLE_ONLY,
  DAILY_BOARD_TITLE,
  DAILY_FINISH_YESTERDAY,
  DAILY_LOAD_ERROR,
  DAILY_NEW_DAY,
  DAILY_PICK_USERNAME,
  DAILY_PICK_USERNAME_NOTE,
  DAILY_REPORT_OPEN,
  DAILY_REPORT_PICK,
  DAILY_NOT_OPEN,
  DAILY_RANK_MOVED_TITLE,
  DAILY_RANK_PENDING_NOTE,
  DAILY_RANK_PENDING_TITLE,
  DAILY_RESULT_TITLE,
  DAILY_TITLE,
  asDaily,
  DAILY_REPORT_ERROR,
  boardClosesLine,
  canReportDailyRow,
  cardTimeLeft,
  dailyAction,
  dailyBoardIsEmpty,
  dailyCardKind,
  dailyDueAt,
  dailyEntryFor,
  dailyMainLabel,
  dailyRankMove,
  dailyStartWords,
  draftPreviewLine,
  dailyReasonMessage,
  dailyResultLine,
  dailyResultState,
  dailyRowAria,
  dailyNeedsUsername,
  dailyRowKey,
  dailyRowName,
  dailyRowSubtitle,
  mergeDailyRows,
  nextDailyPage,
  pinnedDailyYou,
  pointsScoredText,
  startDailySeason,
  streakText,
  yesterdayOpen,
  type DailyBoardResponse,
  type DailyBoardRow,
  type DailyMode,
  type DailyScoring,
  type DailyTodayResponse,
  type DailyWhich,
  type DailyYou,
} from '../lib/simDaily';

/**
 * The Daily Season in the app: the card on the Fantasy Sim start page, the finished result (also shown on the finished daily game) and
 * the daily leaderboard. Web twin: web-next/src/components/SimDaily.tsx. Words and view helpers: lib/simDaily.ts (byte-identical twin).
 * The card hides on a 404 (feature off) and shows "Try again" on a failure, never an empty state. Play happens on the ordinary Sim game screens.
 */

// ------------------------------------------------------------------------------------------------------ the result

/** The finished season: how far it got, the record, the rank move (or that it is being worked out, or why it is not ranked). */
export function DailyResultBlock({ you, scoring, compact = false }: { you: DailyYou; scoring: DailyScoring; compact?: boolean }) {
  const styles = useLeagueStyles();
  const result = you.result;
  if (!result) return null;
  const state = dailyResultState(you, scoring);
  const move = dailyRankMove(result);
  return (
    <View style={styles.stack} testID="daily-result">
      <View style={styles.row}>
        {move ? <RankShield rank={move.after} size={compact ? 32 : 40} decorative /> : null}
        <View style={styles.flex}>
          <AppText style={styles.eyebrow}>{compact ? 'Your result' : DAILY_RESULT_TITLE}</AppText>
          <AppText style={styles.strong} testID="daily-result-line">{dailyResultLine(result)}</AppText>
          <AppText style={styles.body}>{`${pointsScoredText(result.points)} points scored`}</AppText>
        </View>
        {move ? <MoveChip change={move.change} /> : null}
      </View>
      {move ? (
        <>
          <View style={styles.tight} testID="daily-rank-moved">
            <AppText style={styles.eyebrow}>{DAILY_RANK_MOVED_TITLE}</AppText>
            <AppText style={styles.strong}>{moveLine(move)}</AppText>
          </View>
          {compact ? null : <RankBar rank={move.after} label="Progress in this step" />}
        </>
      ) : null}
      {state === 'pending' ? (
        <View style={styles.tight} accessibilityLiveRegion="polite" testID="daily-rank-pending">
          <AppText style={styles.strong}>{DAILY_RANK_PENDING_TITLE}</AppText>
          <AppText style={styles.body}>{DAILY_RANK_PENDING_NOTE}</AppText>
        </View>
      ) : null}
      {state === 'unranked' ? <AppText style={styles.body} testID="daily-unranked">{scoring.message}</AppText> : null}
    </View>
  );
}

/** The result on a finished daily game: first on its screen. Looks up which day the game was (today or yesterday), reads again on return. */
export function SimDailyFinal({ gameId, onOpenBoard }: { gameId: string; onOpenBoard: () => void }) {
  const styles = useLeagueStyles();
  const res = useLeagueLoad<DailyTodayResponse>(useCallback(async () => api.getDaily(), []), dailyDueAt, DAILY_LOAD_ERROR, `daily-final-${gameId}`);
  if (res.state === 'off' || res.state === 'loading') return null;
  const today = asDaily(res.data);
  if (res.state === 'error' || !today) return <ErrorState compact message={res.error || dailyReasonMessage(res.data?.reason, res.data?.message)} onRetry={res.reload} />;
  const entry = dailyEntryFor(today, gameId);
  const streak = streakText(today.streak.days);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={DAILY_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface primary>
        <View style={styles.stack} testID="daily-final">
          <View style={styles.between}>
            <AppText style={styles.eyebrow}>{DAILY_TITLE}</AppText>
            {streak ? <Tag label={streak} tone="positive" testID="daily-streak" /> : null}
          </View>
          {entry && entry.you.result ? <DailyResultBlock you={entry.you} scoring={entry.scoring} /> : null}
          <Button label={DAILY_BOARD_BUTTON} onPress={onOpenBoard} />
        </View>
      </Surface>
    </>
  );
}

// -------------------------------------------------------------------------------------------------- the start sheet

function StartSheet({ open, busy, error, mode, onClose, onStart }: { open: boolean; busy: boolean; error: string; mode: DailyMode | undefined; onClose: () => void; onStart: () => void }) {
  const styles = useLeagueStyles();
  const words = dailyStartWords(mode);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={words.title}
      description={words.free}
      footer={<Button label={words.button} loading={busy} onPress={onStart} />}
    >
      <View style={styles.stack} testID="daily-start-sheet">
        <AppText style={styles.body}>{words.note}</AppText>
        {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------- the card

/** The Daily Season card on the Fantasy Sim start page. `onOpenGame` opens the daily game on the ordinary game screen. Nothing on a 404. */
export function SimDailyCard({ onOpenGame, onOpenBoard }: { onOpenGame: (gameId: string) => void; onOpenBoard: () => void }) {
  const styles = useLeagueStyles();
  const now = useNow(60_000);
  const res = useLeagueLoad<DailyTodayResponse>(useCallback(async () => api.getDaily(), []), dailyDueAt, DAILY_LOAD_ERROR, 'daily');
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const flying = useRef(false);
  const { reload } = res;

  const today = asDaily(res.data);
  const shownDay = today?.day;
  const run = async () => {
    if (flying.current || !shownDay) return; // a second tap while one is out does nothing
    flying.current = true;
    setBusy(true);
    setError('');
    setNote('');
    const out = await startDailySeason({ shown: shownDay, start: () => api.startDaily(), read: () => api.getDaily() });
    flying.current = false;
    setBusy(false);
    if (out.kind === 'open') {
      setSheet(false);
      closeOverlaysThen(() => onOpenGame(out.gameId)); // the start sheet is gone before the game page opens (an iOS pop-up must not close and act in one tick)
      reload();
    } else if (out.kind === 'moved') {
      setSheet(false);
      setNote(DAILY_NEW_DAY);
      reload();
    } else if (out.kind === 'off') {
      setSheet(false);
      reload();
    } else setError(out.message);
  };

  if (res.state === 'off' || res.quiet) return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || DAILY_LOAD_ERROR} onRetry={res.reload} />;
  if (!today) return <ErrorState compact message={dailyReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} />;

  const kind = dailyCardKind(today.you);
  const action = dailyAction(kind);
  const label = dailyMainLabel(kind, today.mode);
  const seatLine = draftPreviewLine(today.theme);
  const streak = streakText(today.streak.days);
  const left = cardTimeLeft(today, now);
  const yesterday = yesterdayOpen(today, now);
  const press = () => {
    if (action === 'sheet') setSheet(true);
    else if (action === 'board') onOpenBoard();
    else if (action === 'open' && today.you.game_id) {
      if (today.you.status === 'starting') void run();
      else onOpenGame(today.you.game_id);
    }
  };
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={DAILY_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface>
        <View style={styles.stack} testID="daily-card">
          <View style={styles.between}>
            <View style={styles.row}>
              <AppText style={styles.eyebrow}>{DAILY_TITLE}</AppText>
              <Tag label={today.mode.label} tone="accent" testID="daily-mode" />
            </View>
            {streak ? <Tag label={streak} tone="positive" testID="daily-streak" /> : null}
          </View>
          <View style={styles.tight}>
            <AppText style={styles.cardTitle} accessibilityRole="header" testID="daily-title">{today.theme.title}</AppText>
            <AppText style={styles.body} testID="daily-theme">{today.theme.description}</AppText>
            {seatLine ? <AppText style={styles.strong} testID="daily-seat">{seatLine}</AppText> : null}
          </View>
          {left ? <AppText style={styles.strong} testID="daily-left">{left}</AppText> : null}
          {kind === 'finished' ? <DailyResultBlock you={today.you} scoring={today.scoring} compact /> : null}
          {kind === 'used' ? (
            <View style={styles.tight} testID="daily-used">
              <AppText style={styles.strong}>{DAILY_ABANDONED_TITLE}</AppText>
              <AppText style={styles.body}>{DAILY_ABANDONED_NOTE}</AppText>
            </View>
          ) : null}
          {note ? <AppText style={styles.body} accessibilityLiveRegion="polite">{note}</AppText> : null}
          {label ? <Button label={label} loading={busy && !sheet} onPress={press} /> : null}
          {!sheet && error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
          {kind === 'finished' && today.you.game_id ? <Button label="View your season" variant="ghost" size="sm" onPress={() => onOpenGame(today.you.game_id!)} /> : null}
          {yesterday ? <ListRow title={DAILY_FINISH_YESTERDAY} subtitle={yesterday.left} onPress={() => onOpenGame(yesterday.gameId)} divider={false} testID="daily-yesterday" /> : null}
        </View>
      </Surface>
      <StartSheet open={sheet} busy={busy} error={error} mode={today.mode} onClose={() => setSheet(false)} onStart={() => void run()} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------------- the leaderboard

function DailyRow({ row, onOpen }: { row: DailyBoardRow; onOpen: (publicId: string) => void }) {
  const styles = useLeagueStyles();
  const id = row.public_id;
  return (
    <ListRow
      avatar={<SimPersonLogo name={row.username ?? dailyRowName(row)} username={row.username} size="row" />}
      title={`${row.place}. ${dailyRowName(row)}`}
      subtitle={dailyRowSubtitle(row)}
      trailing={<AppText style={styles.strong}>{pointsScoredText(row.points)}</AppText>}
      chevron={false}
      onPress={id ? () => onOpen(id) : undefined}
      accessibilityLabel={dailyRowAria(row)}
      testID="daily-row"
    />
  );
}

function BoardNote({ note, closes }: { note?: string; closes: string }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.tight} testID="daily-board-note">
      {note ? <AppText style={styles.body}>{note}</AppText> : null}
      {closes ? <AppText style={styles.strong}>{closes}</AppText> : null}
    </View>
  );
}

/** Report another person's username on the board: pick it, then a reason. The reporter stops seeing it at once. */
function DailyReportSheet({ rows, open, onClose, onSent }: { rows: DailyBoardRow[]; open: boolean; onClose: () => void; onSent: () => void }) {
  const styles = useLeagueStyles();
  const [row, setRow] = useState<DailyBoardRow | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const close = () => {
    setRow(null);
    setReason('');
    setError('');
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!row?.public_id || !reason || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.reportUsername({ public_id: row.public_id }, reason);
      if (res.ok) {
        setDone(true);
        onSent();
      } else setError(dailyReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, DAILY_REPORT_ERROR));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={DAILY_REPORT_OPEN}
      description={row ? `Why is ${dailyRowName(row)} a problem?` : DAILY_REPORT_PICK}
      footer={done ? <Button label="Done" onPress={close} /> : !row ? undefined : <Button label="Send report" loading={busy} disabled={!reason} disabledReason="Pick a reason first." onPress={() => void send()} />}
    >
      {done ? (
        <AppText style={styles.body} accessibilityLiveRegion="polite">{REPORT_DONE}</AppText>
      ) : !row ? (
        <Surface padding="none">
          {rows.filter(canReportDailyRow).map((r) => (
            <ListRow key={r.public_id} avatar={<SimPersonLogo name={r.username ?? ''} username={r.username} size="row" />} title={dailyRowName(r)} onPress={() => setRow(r)} />
          ))}
        </Surface>
      ) : (
        <View style={styles.stack}>
          <View style={styles.wrap}>
            <ReportReasonChips reason={reason} onPick={setReason} />
          </View>
          {error ? <AppText style={styles.body} accessibilityRole="alert">{error}</AppText> : null}
        </View>
      )}
    </Sheet>
  );
}

export function SimDailyLeaderboardView({ onOpenProfile }: { onOpenProfile: (publicId: string) => void }) {
  const styles = useLeagueStyles();
  const gate = useLatestGate();
  const requireUsername = useRequireUsername();
  const now = useNow(60_000);
  const [which, setWhich] = useState<DailyWhich>('today');
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'off'>('loading');
  const [error, setError] = useState('');
  const [items, setItems] = useState<DailyBoardRow[]>([]);
  const [meta, setMeta] = useState<DailyBoardResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const hasRows = useRef(false); // a failed pull keeps the rows on screen and says so, it never replaces them with an error page
  const [loadingMore, setLoadingMore] = useState(false);
  const [reporting, setReporting] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      const failed = (whole: boolean) => {
        if (!whole) setMoreFailed(true);
        else if (hasRows.current) setRefreshFailed(true);
        else setPhase('error');
      };
      try {
        const res = await api.getDailyBoard(which, page);
        if (!current()) return;
        if (!res.ok && res.reason === 'sim_storage_unavailable') return setPhase('off');
        if (!res.ok) {
          setError(dailyReasonMessage(res.reason, res.message));
          return failed(reset);
        }
        setItems((have) => (reset ? (res.rows ?? []) : mergeDailyRows(have, res.rows ?? [])));
        setMeta(res);
        setMoreFailed(false);
        setRefreshFailed(false);
        hasRows.current = true;
        setPhase('ready');
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase('off');
        setError(simErrorText(e, DAILY_BOARD_LOAD_ERROR));
        failed(reset);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [which, gate],
  );

  // A new tab starts over: the old rows go at once so an answer for the other tab never sits under this one (the gate drops a late reply).
  useEffect(() => {
    hasRows.current = false;
    setRefreshFailed(false);
    setPhase('loading');
    setItems([]);
    setMeta(null);
    setMoreFailed(false);
    setLoadingMore(false);
    void fetchPage(1, true);
  }, [fetchPage]);

  const more = (page: number) => {
    if (loadingMore) return;
    setLoadingMore(true);
    void fetchPage(page, false);
  };

  if (phase === 'off') {
    return (
      <LeagueScroll>
        <EmptyState title={DAILY_NOT_OPEN.title} subtitle={DAILY_NOT_OPEN.subtitle} />
      </LeagueScroll>
    );
  }
  const nextPage = meta ? nextDailyPage(meta) : null;
  // Your own place comes first unless you are on the first page, so it never jumps while more rows load.
  const pinned = pinnedDailyYou(items.slice(0, DAILY_BOARD_PAGE_SIZE), meta?.you);
  const closes = meta ? boardClosesLine(meta.closes_at, now) : '';

  return (
    <LeagueScroll onRefresh={() => void fetchPage(1, true)}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{DAILY_BOARD_TITLE}</AppText>
      <SegmentedControl options={DAILY_BOARDS} active={which} onChange={setWhich} />
      {phase === 'loading' ? (
        <SkeletonCard />
      ) : phase === 'error' ? (
        <ErrorState compact message={error || DAILY_BOARD_LOAD_ERROR} onRetry={() => { setPhase('loading'); void fetchPage(1, true); }} />
      ) : meta && dailyBoardIsEmpty({ rows: items, you: meta.you }) ? (
        <>
          <BoardNote note={meta.note} closes={closes} />
          <EmptyState title={DAILY_BOARD_EMPTY.title} subtitle={DAILY_BOARD_EMPTY.subtitle} />
        </>
      ) : (
        <>
          {refreshFailed ? <RefreshFailedStrip text={DAILY_BOARD_LOAD_ERROR} onRetry={() => void fetchPage(1, true)} /> : null}
          {meta ? <BoardNote note={meta.note} closes={closes} /> : null}
          {meta && dailyNeedsUsername({ rows: items, you: meta.you }) ? (
            <Surface>
              <View style={styles.stack} testID="daily-pick-username">
                <AppText style={styles.body}>{DAILY_PICK_USERNAME_NOTE}</AppText>
                <Button label={DAILY_PICK_USERNAME} size="sm" onPress={() => void requireUsername(async () => { await fetchPage(1, true); }, 'Save')} />
              </View>
            </Surface>
          ) : null}
          {pinned ? (
            <>
              <SectionHeading title="Your place" />
              <Surface padding="none"><DailyRow row={pinned} onOpen={onOpenProfile} /></Surface>
            </>
          ) : null}
          <Surface padding="none">
            {items.map((r) => <DailyRow key={dailyRowKey(r)} row={r} onOpen={onOpenProfile} />)}
          </Surface>
          {nextPage === null ? null : moreFailed && !loadingMore ? (
            <ErrorState compact message={error || DAILY_BOARD_MORE_ERROR} onRetry={() => more(nextPage)} />
          ) : (
            <Button label="Show more" variant="ghost" loading={loadingMore} onPress={() => more(nextPage)} />
          )}
          {meta?.day && items.some(canReportDailyRow) ? <Button label={DAILY_REPORT_OPEN} size="sm" variant="ghost" onPress={() => setReporting(true)} /> : null}
          <AppText style={[styles.body, styles.centerText]}>{DAILY_BOARD_PEOPLE_ONLY}</AppText>
        </>
      )}
      {meta?.day ? <DailyReportSheet rows={items} open={reporting} onClose={() => setReporting(false)} onSent={() => void fetchPage(1, true)} /> : null}
    </LeagueScroll>
  );
}
