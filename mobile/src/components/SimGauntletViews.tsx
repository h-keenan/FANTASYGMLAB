import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import Input from './Input';
import ListRow from './ListRow';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import { SimTeamLogo } from './SimTeamIdentity';
import Surface from './GlassCard';
import Tag from './Tag';
import { CutLine, LeagueScroll, YouWash, useLeagueStyles } from './SimLeagueChrome';
import { useLeagueLoad, useNow } from './SimLeagueHooks';
import { LeagueStandings } from './SimLeagueViews';
import { api } from '../lib/api';
import { simErrorText } from '../lib/simErrorText';
import { useLatestGate } from '../lib/useLatestGate';
import {
  GAUNTLET_BACK,
  GAUNTLET_ENTER,
  GAUNTLET_LEAVE,
  GAUNTLET_LEAVE_CONFIRM,
  GAUNTLET_LEAVE_ERROR,
  GAUNTLET_LEAVE_KEEP,
  GAUNTLET_LOAD_ERROR,
  GAUNTLET_NAME_HINT,
  GAUNTLET_NAME_LABEL,
  GAUNTLET_NAME_MAX,
  GAUNTLET_NIGHT_BOARD,
  GAUNTLET_NIGHT_EMPTY,
  GAUNTLET_NIGHT_ERROR,
  GAUNTLET_NIGHT_MORE_ERROR,
  GAUNTLET_NONE,
  GAUNTLET_NOT_OPEN,
  GAUNTLET_PAST_EMPTY,
  GAUNTLET_PAST_ERROR,
  GAUNTLET_POOL_ERROR,
  GAUNTLET_RANKED_BACK,
  GAUNTLET_REVIEW_LINEUP,
  GAUNTLET_TITLE,
  GAUNTLET_VIEW_POOL,
  NIGHT_PAGE_SIZE,
  asGauntlet,
  asNightBoard,
  asPast,
  canLeave,
  championText,
  cutAfter,
  cutLineText,
  enterGauntlet,
  finishDetail,
  finishTitle,
  firstNightLine,
  gauntletCardView,
  gauntletDueAt,
  gauntletEyebrow,
  gauntletHeadline,
  gauntletMain,
  gauntletReasonMessage,
  headerCount,
  lastCutLine,
  ladderPills,
  leaveGauntlet,
  leavePrompt,
  mergeNightRows,
  needsMoreLine,
  nextNightLine,
  nextNightPage,
  nightMixLine,
  nightRowAria,
  nightRowKey,
  nightRowSubtitle,
  nightScoreText,
  nightStatusLine,
  pastAria,
  pastDate,
  pastFieldLine,
  pastYouLine,
  pinnedNightMe,
  placeAgainstLine,
  putOffText,
  signupTimeLines,
  tonightNumber,
  waitingKind,
  youLine,
  type Gauntlet,
  type GauntletNightResponse,
  type GauntletNightRow,
  type GauntletStateResponse,
} from '../lib/simGauntlet';
import { asDay, isLeaguesOff, leagueReasonMessage, type LeagueHomeResponse } from '../lib/simLeagues';
import { subtitleWith } from '../lib/simUsername';
import { useRequireUsername } from '../context/UsernameGateContext';

/**
 * The Gauntlet in the app: the entry card (Sim home and ranked leagues), the page for every stage, and the knockout night board. Web twin:
 * web-next/src/components/SimGauntlet.tsx and SimGauntletNight.tsx. Words and view helpers: lib/simGauntlet.ts (byte-identical twin). The card
 * hides on a 404 or `gauntlet_unavailable` and shows "Try again" on a failure, never an empty state. AI GMs are always counted apart from people.
 */
function useGauntlet(key: string) {
  const load = useCallback(() => api.getGauntlet(), []);
  const due = useCallback((d: GauntletStateResponse) => gauntletDueAt(d, Date.now()), []);
  return useLeagueLoad<GauntletStateResponse>(load, due, GAUNTLET_LOAD_ERROR, key);
}

// ---------------------------------------------------------------------------------------------------------- the card

/** The Gauntlet card where ranked leagues and the Daily Season are offered. One quiet button; it opens the page. Nothing on a 404. */
export function SimGauntletCard({ onOpen }: { onOpen: () => void }) {
  const styles = useLeagueStyles();
  const now = useNow(60_000);
  const res = useGauntlet('gauntlet-card');
  if (res.state === 'off' || res.quiet) return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || GAUNTLET_LOAD_ERROR} onRetry={res.reload} />;
  const g = asGauntlet(res.data);
  if (!g) return <ErrorState compact message={gauntletReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} />;
  const view = gauntletCardView(g, now);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={GAUNTLET_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface>
        <View style={styles.stack} testID="gauntlet-card">
          <View style={styles.between}>
            <AppText style={styles.eyebrow}>{GAUNTLET_TITLE}</AppText>
            <Tag label={view.tag} tone="accent" testID="gauntlet-tag" />
          </View>
          <AppText style={styles.cardTitle} testID="gauntlet-headline">{view.headline}</AppText>
          {view.lines.map((line) => <AppText key={line} style={styles.body}>{line}</AppText>)}
          <Button label={view.button} variant="secondary" onPress={onOpen} />
        </View>
      </Surface>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------- the header

/** The picture's card: eyebrow, headline, pool tag, the ladder, the rule. */
function Header({ g }: { g: Gauntlet }) {
  const styles = useLeagueStyles();
  const pills = ladderPills(g.ladder);
  const line = headerCount(g);
  const count = line === gauntletHeadline(g) ? '' : line;
  const pool = g.you?.pool && !g.you.left ? `Pool ${g.you.pool.pool_no}` : '';
  return (
    <Surface primary>
      <View style={styles.stack} testID="gauntlet-header">
        <View style={styles.between}>
          <View style={styles.flex}>
            <AppText style={styles.eyebrow} testID="gauntlet-eyebrow">{gauntletEyebrow(g)}</AppText>
            <AppText style={styles.pageTitle} testID="gauntlet-headline">{gauntletHeadline(g)}</AppText>
          </View>
          {pool ? <Tag label={pool} tone="accent" testID="gauntlet-pool-tag" /> : null}
        </View>
        {pills.length ? (
          <View style={styles.ladder} testID="gauntlet-ladder">
            {pills.map((p) => (
              <View key={p.key} style={styles.ladderCell} accessible accessibilityLabel={p.aria}>
                <Tag label={p.count} tone={p.status === 'current' ? 'accent' : p.status === 'done' ? 'positive' : 'neutral'} style={styles.centered} />
                <AppText style={styles.caption}>{p.label}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        {count ? <AppText style={styles.body} testID="gauntlet-field">{count}</AppText> : null}
        <AppText style={styles.body}>{g.rules.summary}</AppText>
      </View>
    </Surface>
  );
}

// ---------------------------------------------------------------------------------------------------------- doing things

function EnterForm({ g, reload }: { g: Gauntlet; reload: () => void }) {
  const requireUsername = useRequireUsername();
  const styles = useLeagueStyles();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const flying = useRef(false);
  const runNow = async () => {
    if (flying.current) return; // a second tap while one is out does nothing
    flying.current = true;
    setBusy(true);
    setError('');
    const out = await enterGauntlet({ teamName: name, enter: (n) => api.enterGauntlet(n) });
    flying.current = false;
    setBusy(false);
    if (out.kind === 'entered' || out.kind === 'off') reload();
    else {
      setError(out.message);
      if (out.reload) reload();
    }
  };
  return (
    <Surface>
      <View style={styles.stack} testID="gauntlet-enter">
        <View style={styles.tight}>
          <AppText style={styles.label}>{GAUNTLET_NAME_LABEL}</AppText>
          <Input value={name} maxLength={g.rules.team_name_max || GAUNTLET_NAME_MAX} placeholder={GAUNTLET_NAME_HINT} autoCorrect={false} accessibilityLabel={GAUNTLET_NAME_LABEL} onChangeText={setName} />
        </View>
        {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
        <Button label={GAUNTLET_ENTER} loading={busy} onPress={() => void requireUsername(() => runNow(), 'Save and join')} />
      </View>
    </Surface>
  );
}

/** Leaving is done here, with a confirm that says what happens: before the draw the entry goes, after it an AI GM takes the seat. */
function LeaveControl({ g, reload }: { g: Gauntlet; reload: () => void }) {
  const [error, setError] = useState('');
  return (
    <ConfirmInPlace
      label={GAUNTLET_LEAVE}
      mode="sheet"
      prompt={leavePrompt(g)}
      confirmLabel={GAUNTLET_LEAVE_CONFIRM}
      keepLabel={GAUNTLET_LEAVE_KEEP}
      errorText={error || GAUNTLET_LEAVE_ERROR}
      testID="gauntlet-leave"
      onConfirm={async () => {
        setError('');
        const out = await leaveGauntlet({ leave: () => api.leaveGauntlet() });
        if (out.kind === 'error') {
          setError(out.message);
          return false;
        }
        reload();
        return true;
      }}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------- the pool table

/** The pool's table from the existing league page answer, with the "Top 2 advance" line. A failed read says so; it never looks empty. */
function PoolTable({ g, leagueId, poolNo }: { g: Gauntlet; leagueId: string; poolNo: number }) {
  const styles = useLeagueStyles();
  const load = useCallback(() => api.getLeagueHome(leagueId), [leagueId]);
  const res = useLeagueLoad<LeagueHomeResponse>(load, (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null, GAUNTLET_POOL_ERROR, `gauntlet-pool-${leagueId}`);
  if (res.state === 'off') return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || GAUNTLET_POOL_ERROR} onRetry={res.reload} />;
  const day = res.data.ok ? asDay(res.data) : null;
  if (!day) return <ErrorState compact message={!res.data.ok && res.data.reason ? leagueReasonMessage(res.data.reason, res.data.message) : GAUNTLET_POOL_ERROR} onRetry={res.reload} />;
  const advance = g.rules.advance_per_pool;
  return (
    <View style={styles.stack} testID="gauntlet-pool-table">
      <SectionHeading title={`Pool ${poolNo} standings`} />
      <LeagueStandings rows={day.standings} advanceAfter={advance} advanceLabel={`Top ${advance} advance`} highlightYou />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------- knockout tonight

/** Tonight's board in brief: your place against the cut line, the status. */
function TonightGlance({ night }: { night: number }) {
  const styles = useLeagueStyles();
  const load = useCallback(() => api.getGauntletNight(night, 1, 1), [night]);
  const res = useLeagueLoad<GauntletNightResponse>(load, (d) => d.at ?? null, GAUNTLET_NIGHT_ERROR, `gauntlet-glance-${night}`);
  if (res.state === 'off') return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || GAUNTLET_NIGHT_ERROR} onRetry={res.reload} />;
  if (!res.data.ok && res.data.reason === 'night_not_ready') return <AppText style={styles.body}>{gauntletReasonMessage(res.data.reason, res.data.message)}</AppText>;
  const board = asNightBoard(res.data);
  if (!board) return <ErrorState compact message={GAUNTLET_NIGHT_ERROR} onRetry={res.reload} />;
  const place = placeAgainstLine(board.me, board);
  const mix = nightMixLine(board);
  return (
    <View style={styles.tight} testID="gauntlet-tonight">
      {place ? <AppText style={styles.strong} testID="gauntlet-place">{place}</AppText> : null}
      <AppText style={styles.strong} testID="gauntlet-cut">{cutLineText(board)}</AppText>
      <AppText style={styles.body}>{nightStatusLine(board)}</AppText>
      {mix ? <AppText style={styles.body}>{mix}</AppText> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------- past Gauntlets

function PastGauntlets({ skipSeason }: { skipSeason?: number }) {
  const styles = useLeagueStyles();
  const load = useCallback(() => api.getGauntletResults(), []);
  const res = useLeagueLoad(load, () => null, GAUNTLET_PAST_ERROR, 'gauntlet-past');
  if (res.state === 'off') return null;
  const body = () => {
    if (res.state === 'loading') return <SkeletonCard />;
    if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || GAUNTLET_PAST_ERROR} onRetry={res.reload} />;
    const past = asPast(res.data);
    if (!past) return <ErrorState compact message={GAUNTLET_PAST_ERROR} onRetry={res.reload} />;
    const shown = past.filter((p) => p.season !== skipSeason);
    if (shown.length === 0) return <AppText style={styles.body} testID="gauntlet-past-empty">{GAUNTLET_PAST_EMPTY}</AppText>;
    return (
      <Surface padding="none">
        {shown.map((p) => (
          <ListRow
            key={`${p.season}-${p.finished_at}`}
            avatar={p.champion ? <SimTeamLogo name={p.champion.name} size="row" /> : undefined}
            title={pastYouLine(p)}
            subtitle={[pastDate(p.finished_at), pastFieldLine(p), p.champion ? `Champion: ${championText(p.champion)}` : ''].filter(Boolean).join(' · ')}
            chevron={false}
            accessibilityLabel={pastAria(p)}
            testID="gauntlet-past-row"
          />
        ))}
      </Surface>
    );
  };
  return (
    <View style={styles.stack} testID="gauntlet-past">
      <SectionHeading title="Past Gauntlets" />
      {body()}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------- the page

function Lines({ lines }: { lines: string[] }) {
  const styles = useLeagueStyles();
  return (
    <>
      {lines.filter(Boolean).map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}
    </>
  );
}

type PageHandlers = {
  onOpenPool: (id: string) => void;
  onOpenLineup: (id: string) => void;
  onOpenNight: (night: number) => void;
  onOpenRanked: () => void;
};

function PageBody({ g, reload, now, onOpenPool, onOpenLineup, onOpenNight, onOpenRanked }: { g: Gauntlet; reload: () => void; now: number } & PageHandlers) {
  const styles = useLeagueStyles();
  const main = gauntletMain(g);
  const you = g.you;
  const pool = you?.pool && !you.left ? you.pool : null;
  const leave = canLeave(g) ? <LeaveControl g={g} reload={reload} /> : null;
  const past = <PastGauntlets skipSeason={g.stage === 'finished' ? g.season : undefined} />;

  if (g.stage === 'put_off' && g.putOff) {
    const t = putOffText(g.putOff);
    return (
      <>
        <Surface primary>
          <View style={styles.stack} testID="gauntlet-put-off">
            <AppText style={styles.eyebrow}>{GAUNTLET_TITLE}</AppText>
            <AppText style={styles.pageTitle}>{t.title}</AppText>
            <AppText style={styles.body}>{t.body}</AppText>
            <Button label={GAUNTLET_RANKED_BACK} variant="secondary" onPress={onOpenRanked} />
          </View>
        </Surface>
        {past}
      </>
    );
  }

  if (g.stage === 'signup') {
    const entered = !!you && you.entered && !you.left;
    return (
      <>
        <Header g={g} />
        <Surface>
          <View style={styles.tight} testID="gauntlet-signup">
            <Lines lines={[...signupTimeLines(g.times!, now), needsMoreLine(g)]} />
            {entered ? <AppText style={styles.strong} testID="gauntlet-you">{youLine(g)}</AppText> : null}
          </View>
        </Surface>
        {entered ? null : <EnterForm g={g} reload={reload} />}
        {leave}
        {past}
      </>
    );
  }

  if (g.stage === 'waiting') {
    const kind = waitingKind(g);
    return (
      <>
        <Header g={g} />
        <Surface>
          <View style={styles.tight} testID="gauntlet-waiting">
            <Lines
              lines={[
                kind === 'draw' ? 'The pools are drawn when sign-up closes. You will see your pool here.' : '',
                youLine(g),
                ...signupTimeLines(g.times!, now).slice(1),
                firstNightLine(g.times!),
                'Your lineup sets itself if you are away.',
              ]}
            />
          </View>
        </Surface>
        {main === 'pool' && pool ? <Button label={GAUNTLET_VIEW_POOL} onPress={() => onOpenPool(pool.league_id)} /> : null}
        {leave}
        {past}
      </>
    );
  }

  if (g.stage === 'pool_stage') {
    return (
      <>
        <Header g={g} />
        {pool ? <PoolTable g={g} leagueId={pool.league_id} poolNo={pool.pool_no} /> : <Surface><AppText style={styles.body} testID="gauntlet-you">{youLine(g)}</AppText></Surface>}
        {nextNightLine(g.next) ? <AppText style={styles.body}>{nextNightLine(g.next)}</AppText> : null}
        {main === 'lineup' && pool ? <Button label={GAUNTLET_REVIEW_LINEUP} onPress={() => onOpenLineup(pool.league_id)} /> : null}
        {pool ? <Button label={GAUNTLET_VIEW_POOL} variant="ghost" onPress={() => onOpenPool(pool.league_id)} /> : null}
        {leave}
        {past}
      </>
    );
  }

  if (g.stage === 'knockout') {
    const night = tonightNumber(g);
    const cut = lastCutLine(g);
    const finish = you?.finish ?? null;
    return (
      <>
        <Header g={g} />
        <Surface>
          <View style={styles.stack} testID="gauntlet-knockout">
            <AppText style={styles.eyebrow}>{g.next?.label ?? 'Tonight'}</AppText>
            {night ? <TonightGlance night={night} /> : null}
            <Lines lines={[nextNightLine(g.next), cut ?? '', youLine(g)]} />
            {finish ? (
              <View style={styles.tight} testID="gauntlet-finish">
                <AppText style={styles.strong}>{finishTitle(finish)}</AppText>
                {finishDetail(finish) ? <AppText style={styles.body}>{finishDetail(finish)}</AppText> : null}
              </View>
            ) : null}
            {night ? <Button label={GAUNTLET_NIGHT_BOARD} variant="ghost" onPress={() => onOpenNight(night)} /> : null}
          </View>
        </Surface>
        {main === 'lineup' && pool ? <Button label={GAUNTLET_REVIEW_LINEUP} onPress={() => onOpenLineup(pool.league_id)} /> : null}
        {main === 'lineup' && pool ? <Button label={GAUNTLET_VIEW_POOL} variant="ghost" onPress={() => onOpenPool(pool.league_id)} /> : null}
        {leave}
        {past}
      </>
    );
  }

  // finished
  const finish = you?.finish ?? null;
  return (
    <>
      <Header g={g} />
      <Surface>
        <View style={styles.tight} testID="gauntlet-finished">
          {finish ? (
            <View style={styles.tight} testID="gauntlet-finish">
              <AppText style={styles.eyebrow}>Your finish</AppText>
              <AppText style={styles.cardTitle}>{finishTitle(finish)}</AppText>
              {finishDetail(finish) ? <AppText style={styles.body}>{finishDetail(finish)}</AppText> : null}
            </View>
          ) : (
            <AppText style={styles.body}>You did not play this one.</AppText>
          )}
          {g.champion ? <AppText style={styles.strong} testID="gauntlet-champion">{`Champion: ${championText({ name: g.champion.name, is_you: finish?.finish === 'champion' })}`}</AppText> : null}
        </View>
      </Surface>
      {past}
    </>
  );
}

export function SimGauntletView(handlers: PageHandlers) {
  const styles = useLeagueStyles();
  const now = useNow(60_000);
  const res = useGauntlet('gauntlet-page');
  if (res.state === 'off') {
    return <LeagueScroll><EmptyState icon="trophy-outline" title={GAUNTLET_NOT_OPEN.title} subtitle={GAUNTLET_NOT_OPEN.subtitle} /></LeagueScroll>;
  }
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || GAUNTLET_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  const g = asGauntlet(res.data);
  if (!g) return <LeagueScroll><ErrorState compact message={gauntletReasonMessage(res.data.reason, res.data.message)} onRetry={res.reload} /></LeagueScroll>;
  return (
    <LeagueScroll onRefresh={res.reload}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{GAUNTLET_TITLE}</AppText>
      {res.data.prize ? <AppText style={styles.body} testID="gauntlet-prize">{res.data.prize}</AppText> : null}
      {res.refreshFailed ? <RefreshFailedStrip text={GAUNTLET_LOAD_ERROR} onRetry={res.reload} /> : null}
      {g.stage === 'none' ? (
        <>
          <EmptyState icon="trophy-outline" title={GAUNTLET_NONE.title} subtitle={GAUNTLET_NONE.subtitle} />
          <PastGauntlets />
        </>
      ) : (
        <PageBody g={g} reload={res.reload} now={now} {...handlers} />
      )}
    </LeagueScroll>
  );
}

// ---------------------------------------------------------------------------------------------------------- the night board

function NightRow({ row }: { row: GauntletNightRow }) {
  const styles = useLeagueStyles();
  return (
    <YouWash on={row.is_you}>
      <ListRow
        avatar={<SimTeamLogo name={row.name} size="row" />}
        title={`${row.rank}. ${row.name}`}
        subtitle={subtitleWith(row.username, nightRowSubtitle(row))}
        trailing={<AppText style={styles.strong}>{nightScoreText(row.score)}</AppText>}
        chevron={false}
        accessibilityLabel={nightRowAria(row)}
        testID="gauntlet-night-row"
      />
    </YouWash>
  );
}

/**
 * One knockout night across every pool: the board, paged, with the cut line, and your own row always findable (pinned on top until its page
 * has loaded). AI GMs say so on their row; nothing calls them people.
 */
export function SimGauntletNightView({ night, onOpenGauntlet }: { night: number | null; onOpenGauntlet: () => void }) {
  const styles = useLeagueStyles();
  const gate = useLatestGate();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'off' | 'waiting'>('loading');
  const [error, setError] = useState('');
  const [items, setItems] = useState<GauntletNightRow[]>([]);
  const [meta, setMeta] = useState<GauntletNightResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const hasRows = useRef(false); // a failed pull keeps the rows on screen and says so, it never replaces them with an error page
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      if (night === null) return;
      const current = gate.begin();
      const failed = (whole: boolean) => {
        if (!whole) setMoreFailed(true);
        else if (hasRows.current) setRefreshFailed(true);
        else setPhase('error');
      };
      try {
        const res = await api.getGauntletNight(night, page, NIGHT_PAGE_SIZE);
        if (!current()) return;
        if (!res.ok && res.reason === 'gauntlet_unavailable') return setPhase('off');
        if (!res.ok && res.reason === 'night_not_ready') {
          setError(gauntletReasonMessage(res.reason, res.message));
          return setPhase('waiting');
        }
        const board = asNightBoard(res);
        if (!board) {
          setError(res.ok ? GAUNTLET_NIGHT_ERROR : gauntletReasonMessage(res.reason, res.message, GAUNTLET_NIGHT_ERROR));
          return failed(reset);
        }
        setItems((have) => (reset ? board.items : mergeNightRows(have, board.items)));
        setMeta(board);
        setMoreFailed(false);
        setRefreshFailed(false);
        hasRows.current = true;
        setPhase('ready');
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase('off');
        setError(simErrorText(e, GAUNTLET_NIGHT_ERROR));
        failed(reset);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [night, gate],
  );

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

  if (night === null) {
    return (
      <LeagueScroll>
        <EmptyState icon="trophy-outline" title="That night does not exist" subtitle="There are three knockout nights: 1, 2 and 3." actionLabel={GAUNTLET_BACK} onPressAction={onOpenGauntlet} />
      </LeagueScroll>
    );
  }
  if (phase === 'off') return <LeagueScroll><EmptyState icon="trophy-outline" title={GAUNTLET_NOT_OPEN.title} subtitle={GAUNTLET_NOT_OPEN.subtitle} /></LeagueScroll>;
  if (phase === 'loading') return <LeagueScroll><AppText style={styles.pageTitle} accessibilityRole="header">{`Knockout night ${night}`}</AppText><SkeletonCard /></LeagueScroll>;
  if (phase === 'waiting') {
    return (
      <LeagueScroll>
        <AppText style={styles.pageTitle} accessibilityRole="header">{`Knockout night ${night}`}</AppText>
        <EmptyState icon="trophy-outline" title="Not set yet" subtitle={error} actionLabel={GAUNTLET_BACK} onPressAction={onOpenGauntlet} />
      </LeagueScroll>
    );
  }
  if (phase === 'error' || !meta) {
    return (
      <LeagueScroll>
        <AppText style={styles.pageTitle} accessibilityRole="header">{`Knockout night ${night}`}</AppText>
        <ErrorState compact message={error || GAUNTLET_NIGHT_ERROR} onRetry={() => { setPhase('loading'); void fetchPage(1, true); }} />
      </LeagueScroll>
    );
  }

  const nextPage = nextNightPage(meta);
  const pinned = pinnedNightMe(items, meta.me);
  const place = placeAgainstLine(meta.me, meta);
  const mix = nightMixLine(meta);
  return (
    <LeagueScroll onRefresh={() => void fetchPage(1, true)}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{meta.label ?? `Knockout night ${night}`}</AppText>
      {refreshFailed ? <RefreshFailedStrip text={GAUNTLET_NIGHT_ERROR} onRetry={() => void fetchPage(1, true)} /> : null}
      <Surface primary>
        <View style={styles.tight} testID="gauntlet-night-status">
          {place ? <AppText style={styles.strong} testID="gauntlet-place">{place}</AppText> : null}
          <AppText style={styles.strong}>{cutLineText(meta)}</AppText>
          <AppText style={styles.body}>{nightStatusLine(meta)}</AppText>
          {mix ? <AppText style={styles.body}>{mix}</AppText> : null}
        </View>
      </Surface>
      {pinned ? (
        <>
          <SectionHeading title="Your place" />
          <Surface padding="none"><NightRow row={pinned} /></Surface>
        </>
      ) : null}
      {items.length === 0 ? (
        <EmptyState icon="trophy-outline" title={GAUNTLET_NIGHT_EMPTY.title} subtitle={GAUNTLET_NIGHT_EMPTY.subtitle} />
      ) : (
        <Surface padding="none">
          {items.map((r) => (
            <React.Fragment key={nightRowKey(r)}>
              <NightRow row={r} />
              {cutAfter(r, meta.keep) ? <CutLine label={cutLineText(meta)} /> : null}
            </React.Fragment>
          ))}
        </Surface>
      )}
      {nextPage === null ? null : moreFailed && !loadingMore ? (
        <ErrorState compact message={error || GAUNTLET_NIGHT_MORE_ERROR} onRetry={() => more(nextPage)} />
      ) : (
        <Button label="Show more" variant="ghost" loading={loadingMore} onPress={() => more(nextPage)} />
      )}
      <Button label={GAUNTLET_BACK} variant="ghost" onPress={onOpenGauntlet} />
    </LeagueScroll>
  );
}
