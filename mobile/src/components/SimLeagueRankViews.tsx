import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import Icon from './Icon';
import { LetterGrade } from './LetterGrade';
import ListRow from './ListRow';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import SegmentedControl from './SegmentedControl';
import { Sheet } from './Sheet';
import { SkeletonCard } from './Skeleton';
import { SimPersonLogo } from './SimTeamIdentity';
import Surface from './GlassCard';
import { LeagueScroll, NotOpen, ReportReasonChips, ReportWhat, useLeagueStyles } from './SimLeagueChrome';
import { useLeagueLoad, useNow } from './SimLeagueHooks';
import { CardNameTag, CardRing, CardStylePicker, StyledCard } from './SimCardStyleViews';
import { GradeRing, MoveChip, RankBar, RankShield } from './SimRankParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import type { CardStyleRef } from '../lib/simCardStyles';
import { simErrorText } from '../lib/simErrorText';
import type { SimGradeInput } from '../lib/simGrade';
import { useLatestGate } from '../lib/useLatestGate';
import { REPORT_DONE, isLeaguesOff, leagueReasonMessage, leaguesUnavailable, type LeagueSummary } from '../lib/simLeagues';
import {
  BADGE_PREVIEW,
  BOARD_EMPTY,
  BOARD_LOAD_ERROR,
  BOARD_MORE_ERROR,
  BOARD_PAGE_SIZE,
  BOARD_PEOPLE_ONLY,
  BOARD_SCOPES,
  BOARD_TITLE,
  PROFILE_GONE,
  PROFILE_LOAD_ERROR,
  PROFILE_REPORTED_NOTE,
  PROFILE_REPORT_ERROR,
  PROFILE_REPORT_OPEN,
  PROFILE_TITLE,
  RANK_AI_LINE,
  RANK_CARD_TITLE,
  RANK_LOAD_ERROR,
  RANK_MOVED_TITLE,
  RANK_NONE_NOTE,
  RANK_NONE_TITLE,
  RESULT_LOAD_ERROR,
  RESULT_PENDING_NOTE,
  RESULT_PENDING_TITLE,
  asReady,
  badgeCountText,
  badgeDateLine,
  boardIsEmpty,
  boardNote,
  canReportProfile,
  entryAria,
  entrySubtitle,
  mergeBoard,
  moveLine,
  nextTwistLine,
  nextBoardPage,
  nextLeagueAction,
  pinnedYou,
  placeLine,
  pointParts,
  profileDailyStats,
  profileStats,
  rankFromLabel,
  rankToNextLine,
  reportedProfile,
  resultRows,
  resultState,
  resultSubtitle,
  sinceText,
  thisTwistLine,
  visibleBadges,
  type BoardEntry,
  type BoardScope,
  type LeaderboardResponse,
  type LeagueResult,
  type LeagueResultView,
  type MyRankResponse,
  type ProfileBadge,
  type PublicProfile,
} from '../lib/simLeagueRanks';
import { radii, spacing } from '../theme';
import { USERNAME_COPY, headedByUsername, subtitleWith, usernameLabel } from '../lib/simUsername';

/**
 * Ranks for the ranked Fantasy Sim leagues, app side: the season-finished card on a finished league, "My rank" on the lobby page, the
 * leaderboard and the public profile. Web twin: web-next/src/components/SimLeagueRanks.tsx. Words and view helpers:
 * lib/simLeagueRanks.ts. Every read hides itself on a 404 (feature off) and shows "Try again" on a failure, never an empty state.
 */

// -------------------------------------------------------------------------------------------------- my rank (lobby)

/** A compact card on the ranked leagues page: shield, rank, points to the next step, place. Opens the leaderboard. Nothing on a 404. */
export function SimRankCard({ onOpen }: { onOpen: () => void }) {
  const styles = useLeagueStyles();
  const res = useLeagueLoad<MyRankResponse>(useCallback(async () => api.getLeagueRank(), []), () => null, RANK_LOAD_ERROR, 'rank');
  if (res.state === 'off') return null;
  if (res.state === 'loading') return <SkeletonCard />;
  if (res.state === 'error' || !res.data || !res.data.ok || !res.data.rank) return <ErrorState compact message={res.error || RANK_LOAD_ERROR} onRetry={res.reload} />;
  const d = res.data;
  const rank = d.rank!;
  const place = placeLine(d.place);
  const thisTwist = thisTwistLine(d.twists);
  const nextTwist = nextTwistLine(d.twists);
  return (
    <>
      {res.refreshFailed ? <RefreshFailedStrip text={RANK_LOAD_ERROR} onRetry={res.reload} /> : null}
      <Surface onPress={onOpen} accessibilityLabel={d.has_rank ? `Your rank ${rank.label}. Open the leaderboard.` : 'No rank yet. Open the leaderboard.'}>
        <View style={styles.stack} testID="rank-card">
          <View style={styles.row}>
            <RankShield rank={rank} size={40} decorative />
            <View style={styles.flex}>
              <AppText style={styles.eyebrow}>{RANK_CARD_TITLE}</AppText>
              <AppText style={styles.cardTitle}>{d.has_rank ? rank.label : RANK_NONE_TITLE}</AppText>
              <AppText style={styles.body}>{d.has_rank ? rankToNextLine(rank) : RANK_NONE_NOTE}</AppText>
            </View>
            <View style={styles.endCol}>
              {d.has_rank && d.last_result ? <MoveChip change={d.last_result.rank.points_change} /> : null}
              {d.has_rank && place ? <AppText style={styles.strong}>{place}</AppText> : null}
              <Icon name="chevron-right" size="sm" />
            </View>
          </View>
          {d.has_rank && rank.step_ceiling !== null ? <RankBar rank={rank} label="Progress to the next step" /> : null}
          {thisTwist || nextTwist ? (
            <View style={styles.tight} testID="rank-twists">
              {thisTwist ? <AppText style={styles.body}>{thisTwist}</AppText> : null}
              {nextTwist ? <AppText style={styles.body}>{nextTwist}</AppText> : null}
            </View>
          ) : null}
        </View>
      </Surface>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ season finished

/** The finished league's result, first on its page. `pending` says the grade is being worked out; nothing is drawn when there is none. */
export function SeasonResult({ result, teamName, onJoin }: { result: LeagueResult | null | undefined; teamName: string; onJoin: (id: string) => void }) {
  const styles = useLeagueStyles();
  if (resultState(result) === 'none') return null;
  const ready = asReady(result);
  if (!ready) {
    return (
      <Surface primary>
        <View style={styles.tight} testID="result-pending" accessibilityLiveRegion="polite">
          <AppText style={styles.cardTitle}>{RESULT_PENDING_TITLE}</AppText>
          <AppText style={styles.body}>{RESULT_PENDING_NOTE}</AppText>
        </View>
      </Surface>
    );
  }
  return (
    <>
      <GradeCard result={ready} teamName={teamName} />
      <RankMoved result={ready} />
      <NextLeague onJoin={onJoin} />
    </>
  );
}

function GradeCard({ result, teamName }: { result: LeagueResultView; teamName: string }) {
  const styles = useLeagueStyles();
  return (
    <Surface primary>
      <View style={styles.tight} testID="season-grade">
        <View style={styles.row}>
          <GradeRing letter={result.grade.letter} />
          <View style={styles.flex}>
            <AppText style={styles.eyebrow}>Season grade</AppText>
            {/* team-tap-exempt: a made-up Fantasy Sim team, it has no team sheet to open */}
            <AppText style={styles.cardTitle}>{teamName}</AppText>
            <AppText style={styles.body}>{resultSubtitle(result)}</AppText>
          </View>
        </View>
        <View>
          {resultRows(result.grade).map((r) => (
            <ListRow
              key={r.key}
              title={r.label}
              subtitle={r.text}
              trailing={r.letter ? <LetterGrade grade={{ grade: r.letter } as SimGradeInput} /> : undefined}
              chevron={false}
              divider={false}
              testID={`result-row-${r.key}`}
            />
          ))}
        </View>
      </View>
    </Surface>
  );
}

function RankMoved({ result }: { result: LeagueResultView }) {
  const styles = useLeagueStyles();
  const { rank, points } = result;
  return (
    <Surface>
      <View style={styles.stack} testID="rank-moved">
        <View style={styles.row}>
          <RankShield rank={rank.after} size={40} decorative />
          <View style={styles.flex}>
            <AppText style={styles.eyebrow}>{RANK_MOVED_TITLE}</AppText>
            <AppText style={styles.strong}>{moveLine(rank)}</AppText>
          </View>
          <MoveChip change={rank.points_change} />
        </View>
        <RankBar rank={rank.after} label="Progress in this step" />
        <View style={styles.row}>
          {pointParts(points).map((p) => (
            <View key={p.key} style={[styles.flex, styles.centerItems]} testID={`part-${p.key}`}>
              <AppText style={styles.cardTitle}>{p.text}</AppText>
              <AppText style={styles.caption}>{p.label}</AppText>
            </View>
          ))}
        </View>
        {points.autopilot ? <AppText style={styles.body} testID="rank-ai-line">{RANK_AI_LINE}</AppText> : null}
      </View>
    </Surface>
  );
}

/** Join the next Monday league while sign-up is open, else the date it opens or starts. */
function NextLeague({ onJoin }: { onJoin: (id: string) => void }) {
  const styles = useLeagueStyles();
  const now = useNow(60_000);
  const res = useLeagueLoad(useCallback(() => api.listOpenLeagues(), []), () => null, RESULT_LOAD_ERROR, 'next-league');
  if (res.state === 'off' || res.state === 'loading') return null;
  if (res.state === 'error' || !res.data) return <ErrorState compact message={res.error || RESULT_LOAD_ERROR} onRetry={res.reload} />;
  if (!res.data.ok) return <ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} />;
  const next = nextLeagueAction((res.data.leagues ?? []) as LeagueSummary[], now);
  return next.kind === 'join' ? (
    <Button label={`Join ${next.name}`} onPress={() => onJoin(next.id)} />
  ) : (
    <AppText style={[styles.body, styles.centerText]} testID="next-league-date">{next.text}</AppText>
  );
}

// ---------------------------------------------------------------------------------------------------- leaderboard

function BoardRow({ entry, onOpen }: { entry: BoardEntry; onOpen: (publicId: string) => void }) {
  const styles = useLeagueStyles();
  const id = entry.public_id;
  const byUsername = headedByUsername(entry.team_name, entry.username); // nobody named this team: the username says who it is
  return (
    <ListRow
      avatar={<CardRing card={entry.card}><SimPersonLogo name={byUsername ? entry.username! : entry.team_name} username={entry.username} size="row" /></CardRing>}
      title={`${entry.place}. ${byUsername ? usernameLabel(entry.username) : entry.team_name}`}
      subtitle={byUsername ? entrySubtitle(entry) : subtitleWith(entry.username, entrySubtitle(entry))}
      trailing={
        <View style={styles.row}>
          <RankShield rank={entry.rank} size={22} decorative />
          <AppText style={styles.strong}>{entry.points.toLocaleString('en-US')}</AppText>
        </View>
      }
      chevron={false}
      onPress={id ? () => onOpen(id) : undefined}
      accessibilityLabel={entryAria(entry)}
      testID="board-row"
    />
  );
}

export function SimLeagueLeaderboardView({ onOpenProfile }: { onOpenProfile: (publicId: string) => void }) {
  const styles = useLeagueStyles();
  const gate = useLatestGate();
  const [scope, setScope] = useState<BoardScope>('season');
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'off'>('loading');
  const [error, setError] = useState('');
  const [items, setItems] = useState<BoardEntry[]>([]);
  const [meta, setMeta] = useState<LeaderboardResponse | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const hasRows = useRef(false); // a failed pull keeps the rows on screen and says so, it never replaces them with an error page
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      const failed = (whole: boolean) => {
        if (!whole) setMoreFailed(true);
        else if (hasRows.current) setRefreshFailed(true);
        else setPhase('error');
      };
      try {
        const res = await api.getLeagueLeaderboard(scope, page, BOARD_PAGE_SIZE);
        if (!current()) return;
        if (leaguesUnavailable(res)) return setPhase('off');
        if (!res.ok) {
          setError(leagueReasonMessage(res.reason, res.message));
          return failed(reset);
        }
        setItems((have) => (reset ? (res.entries ?? []) : mergeBoard(have, res.entries ?? [])));
        setMeta(res);
        setMoreFailed(false);
        setRefreshFailed(false);
        hasRows.current = true;
        setPhase('ready');
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase('off');
        setError(simErrorText(e, BOARD_LOAD_ERROR));
        failed(reset);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [scope, gate],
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

  if (phase === 'off') return <NotOpen />;
  const nextPage = meta ? nextBoardPage(meta) : null;
  // Your own place stays at the top unless you are on the first page, so it never jumps while more rows load.
  const pinned = pinnedYou(items.slice(0, BOARD_PAGE_SIZE), meta?.you);

  return (
    <LeagueScroll onRefresh={() => void fetchPage(1, true)}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{BOARD_TITLE}</AppText>
      <SegmentedControl options={BOARD_SCOPES} active={scope} onChange={setScope} />
      {phase === 'loading' ? (
        <SkeletonCard />
      ) : phase === 'error' ? (
        <ErrorState compact message={error || BOARD_LOAD_ERROR} onRetry={() => { setPhase('loading'); void fetchPage(1, true); }} />
      ) : meta && boardIsEmpty({ entries: items, you: meta.you }) ? (
        <EmptyState title={BOARD_EMPTY.title} subtitle={BOARD_EMPTY.subtitle} />
      ) : (
        <>
          {refreshFailed ? <RefreshFailedStrip text={BOARD_LOAD_ERROR} onRetry={() => void fetchPage(1, true)} /> : null}
          {pinned ? (
            <>
              <SectionHeading title="Your place" />
              <Surface padding="none"><BoardRow entry={pinned} onOpen={onOpenProfile} /></Surface>
            </>
          ) : null}
          {meta ? <SectionHeading title={boardNote(meta)} /> : null}
          <Surface padding="none">
            {items.map((e) => <BoardRow key={e.public_id ?? `place-${e.place}`} entry={e} onOpen={onOpenProfile} />)}
          </Surface>
          {nextPage === null ? null : moreFailed && !loadingMore ? (
            <ErrorState compact message={error || BOARD_MORE_ERROR} onRetry={() => more(nextPage)} />
          ) : (
            <Button label="Show more" variant="ghost" loading={loadingMore} onPress={() => more(nextPage)} />
          )}
          <AppText style={[styles.body, styles.centerText]}>{BOARD_PEOPLE_ONLY}</AppText>
        </>
      )}
    </LeagueScroll>
  );
}

// ------------------------------------------------------------------------------------------------------ the profile

const BADGE_ICON: Record<string, 'star-filled' | 'check' | 'star'> = { champion: 'star-filled', best_draft: 'check', gauntlet_champion: 'star-filled' };

function BadgeMark({ badge }: { badge: ProfileBadge }) {
  const { colors } = useThemeMode();
  const rank = rankFromLabel(badge.rank);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 40, height: 40, borderRadius: radii.pill, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}
    >
      {rank ? <RankShield rank={rank} size={20} decorative /> : <Icon name={BADGE_ICON[badge.kind] ?? 'star'} size="md" color={colors.textPrimary} />}
    </View>
  );
}

function ReportProfileSheet({ publicId, username, open, onClose, onSent }: { publicId: string; username?: string; open: boolean; onClose: () => void; onSent: () => void }) {
  const styles = useLeagueStyles();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [what, setWhat] = useState<'team' | 'username'>('team');
  const close = () => {
    setWhat('team');
    setReason('');
    setError('');
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = what === 'username' && username ? await api.reportUsername({ public_id: publicId }, reason) : await api.reportLeagueProfileName(publicId, reason);
      if (res.ok) {
        setDone(true);
        onSent();
      } else setError(leagueReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, PROFILE_REPORT_ERROR));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={what === 'username' && username ? USERNAME_COPY.reportAction : PROFILE_REPORT_OPEN}
      description={what === 'username' && username ? 'Why is this username a problem?' : 'Why is this name a problem?'}
      footer={done ? <Button label="Done" onPress={close} /> : <Button label="Send report" loading={busy} disabled={!reason} disabledReason="Pick a reason first." onPress={() => void send()} />}
    >
      {done ? (
        <AppText style={styles.body} accessibilityLiveRegion="polite">{REPORT_DONE}</AppText>
      ) : (
        <View style={styles.stack}>
          {username ? <ReportWhat what={what} onPick={setWhat} /> : null}
          <View style={styles.wrap}>
            <ReportReasonChips reason={reason} onPick={setReason} />
          </View>
          {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
        </View>
      )}
    </Sheet>
  );
}

function ProfileBody({ profile, reload }: { profile: PublicProfile; reload: () => void }) {
  const styles = useLeagueStyles();
  const { colors } = useThemeMode();
  const [expanded, setExpanded] = useState(false);
  const [reporting, setReporting] = useState(false);
  // A style picked below shows on the card at once. It is tied to this profile answer, so a newer one from the server wins.
  const [picked, setPicked] = useState<{ from: PublicProfile; card: CardStyleRef } | null>(null);
  const card = picked?.from === profile ? picked.card : profile.card;
  const shown = visibleBadges(profile.badges, expanded);
  const dailyStats = profileDailyStats(profile);
  return (
    <>
      <StyledCard card={card}>
        <View style={styles.stack} testID="profile-card">
          <View style={styles.row}>
            <SimPersonLogo name={headedByUsername(profile.team_name, profile.username) ? profile.username! : profile.team_name} username={profile.username} size="hero" />
            <View style={styles.flex}>
              {/* team-tap-exempt: a made-up Fantasy Sim team, it has no team sheet to open */}
              <AppText style={styles.cardTitle}>{headedByUsername(profile.team_name, profile.username) ? usernameLabel(profile.username) : profile.team_name}</AppText>
              {profile.username && !headedByUsername(profile.team_name, profile.username) ? <AppText style={styles.body} numberOfLines={1} testID="profile-username">{usernameLabel(profile.username)}</AppText> : null}
              <AppText style={styles.body}>{[profile.rank.label, sinceText(profile.member_since)].filter(Boolean).join(' · ')}</AppText>
              <CardNameTag card={card} />
            </View>
            <RankShield rank={profile.rank} size={44} />
          </View>
          <View style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md }]}>
            {profileStats(profile).map((s) => (
              <View key={s.key} style={[styles.flex, styles.centerItems, styles.tight]} testID={`stat-${s.key}`}>
                {s.grade ? <LetterGrade grade={{ grade: s.grade } as SimGradeInput} size="md" /> : <AppText style={styles.strong}>{s.value}</AppText>}
                <AppText style={styles.caption}>{s.label}</AppText>
              </View>
            ))}
          </View>
          {dailyStats.length > 0 ? (
            <View style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md }]}>
              {dailyStats.map((s) => (
                <View key={s.key} style={[styles.flex, styles.centerItems, styles.tight]} testID={`stat-${s.key}`}>
                  <AppText style={styles.strong}>{s.value}</AppText>
                  <AppText style={styles.caption}>{s.label}</AppText>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </StyledCard>
      {canReportProfile(profile) ? <Button label={PROFILE_REPORT_OPEN} size="sm" variant="ghost" onPress={() => setReporting(true)} /> : null}
      {reportedProfile(profile) ? <AppText style={styles.body} accessibilityLiveRegion="polite">{PROFILE_REPORTED_NOTE}</AppText> : null}
      <SectionHeading title="Badges" caption={badgeCountText(profile.badges.length)} />
      {profile.badges.length === 0 ? (
        <AppText style={styles.body}>No badges yet.</AppText>
      ) : (
        <Surface padding="none">
          {shown.map((b, i) => (
            <ListRow key={`${b.kind}-${b.date}-${i}`} avatar={<BadgeMark badge={b} />} title={b.label} subtitle={badgeDateLine(b)} chevron={false} testID="badge-row" />
          ))}
        </Surface>
      )}
      {profile.badges.length > BADGE_PREVIEW ? <Button label={expanded ? 'Show fewer' : `Show all ${profile.badges.length}`} size="sm" variant="ghost" onPress={() => setExpanded((v) => !v)} /> : null}
      {profile.is_you && profile.card ? <CardStylePicker teamName={profile.team_name} username={profile.username} onWorn={(worn) => setPicked({ from: profile, card: worn })} /> : null}
      <ReportProfileSheet publicId={profile.public_id} username={profile.username && profile.username !== 'Player' ? profile.username : undefined} open={reporting} onClose={() => setReporting(false)} onSent={reload} />
    </>
  );
}

export function SimLeagueProfileView({ publicId, onBoard }: { publicId: string; onBoard: () => void }) {
  const styles = useLeagueStyles();
  const res = useLeagueLoad(useCallback(() => api.getLeagueProfile(publicId), [publicId]), () => null, PROFILE_LOAD_ERROR, publicId);
  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || PROFILE_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  if (res.data.reason === 'profile_not_found') {
    return (
      <LeagueScroll>
        <EmptyState title={PROFILE_GONE.title} subtitle={PROFILE_GONE.subtitle} actionLabel={BOARD_TITLE} onPressAction={onBoard} />
      </LeagueScroll>
    );
  }
  if (!res.data.ok || !res.data.profile) return <LeagueScroll><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></LeagueScroll>;
  return (
    <LeagueScroll onRefresh={res.reload}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{PROFILE_TITLE}</AppText>
      {res.refreshFailed ? <RefreshFailedStrip text={PROFILE_LOAD_ERROR} onRetry={res.reload} /> : null}
      <ProfileBody profile={res.data.profile} reload={res.reload} />
    </LeagueScroll>
  );
}
