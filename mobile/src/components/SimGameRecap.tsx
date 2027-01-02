import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AccentCard from './AccentCard';
import GlassCard from './GlassCard';
import ListRow from './ListRow';
import { SimFace } from './SimHomeParts';
import { simRecapInjuryRowView, simRecapWaiverRowView } from '../lib/simHomeView';
import { SimAchievementsModule } from './SimAchievements';
import type { SimAchievementsPayload } from '../lib/simAchievements';
import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import { Confetti, CountUp } from './Motion';
import PositionBadge from './PositionBadge';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import { SkeletonCard } from './Skeleton';
import { SimDynastyResult } from './SimGameDynasty';
import { SimStandingsList } from './SimGameLeague';
import { SimPlayerChip, SimPlayerLine, SimPopIn, SimStat, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { SeasonReviewSections, ReviewDeltaText, ReviewGlyphChip, REVIEW_ICON } from './SeasonReviewSections';
import { SeasonWrappedLauncher } from './SeasonWrapped';
import SimReviewShareModal from './SimReviewShareModal';
import { SimDailyFinal } from './SimDailyViews';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { GRADING_LINE, gradingRetryPause } from '../lib/gradingRetry';
import {
  simFmtPts,
  normalizeSimResult,
  simGameReasonMessage,
  simSlotRepeatsPosition,
  simGradeTone,
  simIsDynastyResult,
  simPlayoffOutcomeTone,
  simPlayoffResultLabel,
  simPlayoffRoundLabel,
  simResultLabel,
  simResultTone,
  simSlotLabels,
  simTeamNameMap,
  type SimGameResult,
  type SimWeekRecap,
} from '../lib/simGame';
import { ordinal } from '../lib/simLeagues';
import { realSeasonNote } from '../lib/simReal';
import { buildReviewShareModel, buildSimReviewSections } from '../lib/simReview';
import { SIM_REVIEW_COLLAPSED_ON_PHONE, SIM_REVIEW_VIEWS, simReviewViewFor, type SimReviewView } from '../lib/simLayout';
import { spacing, type ThemeColors, FS } from '../theme';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';
import { SimRecapSubNote } from './SimAutosubParts';
import { recapAutosubCount } from '../lib/simAutosub';

/** One week's recap: the score lands first, then your starters, the league and what changed. */
export function SimWeekRecapView({
  recap,
  index,
  total,
  ctx,
  onNext,
  onClose,
}: {
  recap: SimWeekRecap;
  index: number;
  total: number;
  ctx: SimCtx;
  onNext: () => void;
  onClose: () => void;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Your team plus every team the recap's standings name, so a champion that is not you is named. Web twin.
  const names = simTeamNameMap([...(ctx.game.you ? [{ team_id: ctx.game.you.team_id, name: ctx.game.you.name }] : []), ...(recap.standings ?? []).map((row) => ({ team_id: row.team_id, name: row.name }))]);
  const game = recap.your_game;
  const youId = ctx.game.you?.team_id;
  const title = recap.kind === 'playoff' ? `${simPlayoffRoundLabel(recap.week, ctx.game.settings)} recap` : `Week ${recap.week} recap`;
  const slotLabels = game ? simSlotLabels(game.starters.map((s) => ({ slot: s.slot }))) : [];
  const last = index + 1 >= total;
  const tone = simResultTone(game?.result);
  const toneColor = simToneColor(tone, colors);
  const myWaivers = (recap.waivers ?? []).filter((w) => w.team_id === youId);
  return (
    <View style={common.stack} testID="week-recap">
      <AccentCard accent={toneColor}>
        <AppText style={styles.kicker}>
          {title}
          {total > 1 ? ` · ${index + 1} of ${total}` : ''}
        </AppText>
        {game ? (
          <SimPopIn key={recap.week} style={common.stack}>
            <View style={common.rowBetween}>
              <SimToneBadge label={simResultLabel(game.result)} tone={tone} />
              <AppText style={common.muted}>vs {game.opponent_name}</AppText>
            </View>
            <View style={styles.score} accessible accessibilityLabel={`You ${simFmtPts(game.your_pts)}, ${game.opponent_name} ${simFmtPts(game.opp_pts)}`}>
              <CountUp value={game.your_pts} render={(text) => <AppText style={[styles.scoreYou, { color: toneColor }]}>{text}</AppText>} />
              <AppText style={common.muted}>to</AppText>
              <AppText style={styles.scoreOpp}>{simFmtPts(game.opp_pts)}</AppText>
            </View>
            {game.optimal_pts != null ? (
              <AppText style={[common.muted, common.center]}>
                Your best possible lineup scored {simFmtPts(game.optimal_pts)}
                {game.efficiency != null ? ` (${Math.round(game.efficiency * 100)}% efficiency)` : ''}.
              </AppText>
            ) : null}
          </SimPopIn>
        ) : (
          <AppText style={common.bodyStrong}>You had a bye this week.</AppText>
        )}
        <Confetti wonTitle={recap.season_complete && recap.champion != null && recap.champion === youId} />
        {recap.season_complete ? (
          <View style={common.row}>
            <ReviewGlyphChip glyph="trophy" tone="success" size={24} />
            <AppText style={[common.bodyStrong, common.grow, { color: colors.success }]} accessibilityLiveRegion="polite">
              The season is over{recap.champion ? ` and ${names[recap.champion] ?? 'the champion'} won it all` : ''}.
            </AppText>
          </View>
        ) : null}
      </AccentCard>

      {game ? (
        <View>
          <SectionHeading title={recapAutosubCount(game.starters) ? `Your starters · ${recapAutosubCount(game.starters)}` : 'Your starters'} icon={REVIEW_ICON.lineup} />
          {game.starters.map((s, i) => (
            <View key={`${s.slot}-${i}`} style={common.row}>
              <View style={common.slotCol}>
                <PositionBadge position={s.slot} label={slotLabels[i]} />
              </View>
              <View style={common.grow}>
                {s.player ? (
                  <SimPlayerLine
                    player={s.player}
                    hidePosition={simSlotRepeatsPosition(s.slot, s.player.pos)}
                    trailing={
                      <>
                        {s.flag ? <SimToneBadge label={s.flag === 'bye' ? 'Bye' : 'Out'} tone={s.flag === 'bye' ? 'warning' : 'danger'} /> : null}
                        <SimStat label="Pts" value={simFmtPts(s.pts)} tone={s.pts >= s.player.projection ? 'success' : 'muted'} />
                      </>
                    }
                  />
                ) : (
                  <AppText style={[common.small, { color: colors.warning, paddingVertical: spacing.sm }]}>Empty slot (0 points)</AppText>
                )}
                <SimRecapSubNote row={s} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {recap.mvp || recap.bust ? (
        <View style={common.row}>
          {recap.mvp ? (
            <View style={common.grow}>
              <AccentCard accent={colors.success} compact>
                <View style={common.row}>
                  <ReviewGlyphChip glyph="boom" tone="success" size={22} />
                  <AppText style={[common.small, { color: colors.success, fontWeight: '700' }]}>Week MVP</AppText>
                </View>
                <SimPlayerChip player={recap.mvp.player} />
                <ReviewDeltaText text={`${simFmtPts(recap.mvp.pts)} pts`} tone="success" small />
              </AccentCard>
            </View>
          ) : null}
          {recap.bust ? (
            <View style={common.grow}>
              <AccentCard accent={colors.warning} compact>
                <View style={common.row}>
                  <ReviewGlyphChip glyph="bust" tone="warning" size={22} />
                  <AppText style={[common.small, { color: colors.warning, fontWeight: '700' }]}>Biggest bust</AppText>
                </View>
                <SimPlayerChip player={recap.bust.player} />
                <ReviewDeltaText text={`${simFmtPts(recap.bust.pts)} pts`} tone="warning" small />
              </AccentCard>
            </View>
          ) : null}
        </View>
      ) : null}

      {(recap.injuries ?? []).length > 0 ? (
        <View style={common.stack}>
          <SectionHeading title="Injuries" icon={REVIEW_ICON.injury} />
          <GlassCard open padding="none">
            {recap.injuries!.map((inj, i) => {
              const v = simRecapInjuryRowView(inj);
              const player = { ...inj.player, status: 'out' as const, out_weeks: inj.weeks, injury: inj.injury };
              return (
                <ListRow
                  key={i}
                  avatar={<SimFace player={inj.player} />}
                  title={v.title}
                  subtitle={v.subtitle}
                  trailing={<SimToneBadge label={v.badge ?? ''} tone="danger" />}
                  onPress={() => ctx.openPlayer(player)}
                  accessibilityLabel={v.spoken}
                  divider={i < recap.injuries!.length - 1}
                  testID="recap-injury-row"
                />
              );
            })}
          </GlassCard>
        </View>
      ) : null}

      {myWaivers.length > 0 ? (
        <View style={common.stack}>
          <SectionHeading title="Your waiver claims" icon={REVIEW_ICON.waiver} />
          <GlassCard open padding="none">
            {myWaivers.map((w, i) => {
              const v = simRecapWaiverRowView(w);
              return (
                <ListRow
                  key={i}
                  avatar={<SimFace player={w.add} />}
                  title={v.title}
                  subtitle={v.subtitle}
                  trailing={<SimToneBadge label={v.badge ?? ''} tone={w.ok ? 'success' : 'muted'} />}
                  onPress={() => ctx.openPlayer(w.add)}
                  accessibilityLabel={v.spoken}
                  divider={i < myWaivers.length - 1}
                  testID="recap-waiver-row"
                />
              );
            })}
          </GlassCard>
        </View>
      ) : null}

      {(recap.standings ?? []).length > 0 ? (
        <View style={common.stack}>
          <SectionHeading title="Standings" icon={REVIEW_ICON.rank} />
          <SimStandingsList rows={recap.standings!} playoffTeams={ctx.game.settings.playoff_teams} />
        </View>
      ) : null}

      {!recap.season_complete && ctx.game.settings.mode !== 'dynasty' ? (
        <SeasonWrappedLauncher label="Season so far" load={() => api.getSimGameWrapped(ctx.gameId).then((b) => b.wrapped)} />
      ) : null}

      {!last ? <Button label="Next round" onPress={onNext} /> : <Button label={recap.season_complete ? (ctx.game.status === 'offseason' ? 'Go to the offseason' : ctx.game.settings.mode === 'dynasty' ? 'See your dynasty review' : 'See your final grade') : 'Back to your team'} onPress={onClose} />}
    </View>
  );
}

/** The finished Daily Season's result (and the one button to its board) above the review. */
function DailyFinalSlot({ gameId }: { gameId: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return <SimDailyFinal gameId={gameId} onOpenBoard={() => navigation.navigate('SimDailyBoard')} />;
}

/** Final screen: champion, record, grade and the decisions that mattered. */
export function SimFinalView({ ctx, onNewGame, onHub }: { ctx: SimCtx; onNewGame: () => void; onHub: () => void }) {
  const { gameId, game } = ctx;
  const league = ctx.caps?.kind === 'league'; // a shared league: no Play again, and the hub is the league's own results page
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [result, setResult] = useState<SimGameResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [failMessage, setFailMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [grading, setGrading] = useState(false);
  const autoAsks = useRef(0);
  const [sharing, setSharing] = useState(false);
  const [tab, setTab] = useState<SimReviewView>('overview');
  const [achievements, setAchievements] = useState<SimAchievementsPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    api
      .getSimGameResult(gameId)
      .then((body) => {
        if (cancelled) return;
        setGrading(false);
        if (body.result) {
          setResult(body.result);
          setAchievements(body.achievements ?? null);
        } else {
          setFailMessage(simGameReasonMessage(body.reason, body));
          setFailed(true);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // Only slow or busy: the server finishes and saves the grade, so keep loading and ask again with a growing pause.
        const pause = gradingRetryPause(error, autoAsks.current);
        if (pause === null) {
          setGrading(false);
          setFailed(true);
          return;
        }
        autoAsks.current += 1;
        setGrading(true);
        timer = setTimeout(() => setAttempt((n) => n + 1), pause);
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [gameId, attempt]);

  if (failed) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.finalResult}
        message={failMessage || 'Your season is saved. Try again in a moment.'}
        onRetry={() => {
          autoAsks.current = 0;
          setFailed(false);
          setFailMessage('');
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!result) {
    return (
      <View style={common.stack}>
        {grading ? (
          <AppText style={common.muted} accessibilityLiveRegion="polite">
            {GRADING_LINE}
          </AppText>
        ) : null}
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </View>
    );
  }

  const view = normalizeSimResult(result);
  // A dynasty result has no grade and no review (both null): the summary stands in their place.
  const dynasty = simIsDynastyResult(result);
  const sections = dynasty ? [] : buildSimReviewSections({ decisions: view.decisions, review: result.review, components: result.grade?.components });
  const tone = simGradeTone(view.letter);
  const toneColor = simToneColor(tone, colors);
  const mine = view.mine;
  const finalPlace = ctx.caps?.real && mine?.rank ? ordinal(mine.rank) : '';
  const youWon = Boolean(view.championId && view.championId === mine?.team_id);
  const record = mine ? `${mine.wins}-${mine.losses}${mine.ties ? `-${mine.ties}` : ''}` : '';
  const shareModel = buildReviewShareModel({
    letter: view.letter,
    gradeTone: tone,
    teamName: mine?.name ?? '',
    teamId: mine?.team_id ?? null,
    playoffResult: mine?.playoff_result,
    isChampion: youWon,
    record,
    finish: mine ? view.standings.findIndex((row) => row.team_id === mine.team_id) + 1 || null : null,
    summary: result.grade?.summary,
    championName: view.championName,
    sections: sections,
  });
  return (
    <View style={common.stack} testID="final-result">
      {game.daily ? <DailyFinalSlot gameId={gameId} /> : null}
      {dynasty ? <SimDynastyResult summary={result.dynasty} onNewGame={onNewGame} onHub={onHub} /> : (
      <AccentCard accent={toneColor}>
        <AppText style={styles.kicker}>Season in review</AppText>
        <SimPopIn style={common.row}>
          {/* A real league has no letter grade: its big mark is the final place; with neither there is no box at all. */}
          {view.letter || (ctx.caps?.real && finalPlace) ? (
            <AppText style={[styles.grade, { color: toneColor }]} accessibilityLabel={view.letter ? `Grade ${view.letter}` : `Finished ${finalPlace}`}>
              {view.letter || finalPlace}
            </AppText>
          ) : null}
          <View style={common.grow}>
            <View style={common.wrapRow}>
              {record ? <AppText style={common.title}>{record}</AppText> : null}
              {mine ? <SimToneBadge label={simPlayoffResultLabel(mine.playoff_result)} tone={simPlayoffOutcomeTone(mine.playoff_result)} /> : null}
            </View>
            {view.championName ? (
              <View style={common.row}>
                <Ionicons name="trophy-outline" size={14} color={youWon ? colors.success : colors.textTertiary} />
                <AppText style={common.muted}>
                  Champion: {view.championName}
                  {youWon ? ' (you)' : ''}
                </AppText>
              </View>
            ) : null}
          </View>
        </SimPopIn>
        {view.summaryText ? <AppText style={common.body}>{view.summaryText}</AppText> : null}
        {/* One primary action: Play again, on its own row. Everything else is secondary and sits below it. A Daily Season has no second season: its card above holds the main button. */}
        {game.daily || league ? null : <Button label="Play again" onPress={onNewGame} style={{ alignSelf: 'stretch' }} />}
        {league ? <Button label="League results" onPress={onHub} style={{ alignSelf: 'stretch' }} /> : null}
        <View style={common.stack}>
          {league ? null : <Button label="All games" variant="secondary" onPress={onHub} style={{ alignSelf: 'stretch' }} />}
          <Button label="Share your season" variant="secondary" onPress={() => setSharing(true)} style={{ alignSelf: 'stretch' }} />
          <SeasonWrappedLauncher label="Season Wrapped" fullWidth load={() => api.getSimGameWrapped(gameId).then((b) => b.wrapped)} />
        </View>
      </AccentCard>
      )}

      {league ? null : <SimAchievementsModule payload={achievements} seasonNo={game.dynasty?.season_no ?? 1} id="final.achievements" openOnPhone />}

      {dynasty ? null : <SegmentedTabBar options={SIM_REVIEW_VIEWS.map((v) => ({ key: v.value, label: v.label, glyph: v.glyph }))} active={tab} onChange={setTab} />}
      {dynasty || tab === 'standings' ? (
        <View style={common.stack} accessibilityLabel="Final standings">
          <SectionHeading title="Final standings" icon="analytics-outline" />
          <AccentCard accent={colors.accent} compact>
          {view.standings.map((row, i) => (
              <View key={row.team_id} style={[common.row, i < view.standings.length - 1 && common.divider, { paddingVertical: spacing.sm }]}>
                <AppText style={[row.is_you ? common.bodyStrong : common.body, common.grow]}>
                  {i + 1}. {row.name}
                  {row.is_you ? ' (you)' : ''}
                </AppText>
                <SimToneBadge label={simPlayoffResultLabel(row.playoff_result)} tone={simPlayoffOutcomeTone(row.playoff_result)} />
                <AppText style={[common.bodyStrong, { width: 44, textAlign: 'right' }]}>
                  {row.wins}-{row.losses}
                  {row.ties ? `-${row.ties}` : ''}
                </AppText>
              </View>
          ))}
          </AccentCard>
        </View>
      ) : (
        <SeasonReviewSections sections={sections} only={sections.filter((sec) => simReviewViewFor(sec.id) === tab).map((sec) => sec.id)} closed={SIM_REVIEW_COLLAPSED_ON_PHONE} />
      )}
      <AppText style={common.muted}>
        {ctx.caps?.real
          ? realSeasonNote(game.settings.regular_weeks)
          : league
          ? `A game, not a forecast. Season ${game.settings.regular_weeks} weeks plus playoffs with your league; nothing here touches your real leagues.`
          : `A game, not a forecast. Season ${game.settings.regular_weeks} weeks plus playoffs against AI managers; nothing here touches your real leagues.`}
      </AppText>
      {dynasty ? null : <SimReviewShareModal visible={sharing} onClose={() => setSharing(false)} model={shareModel} sections={sections} />}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    score: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: spacing.md },
    scoreYou: { fontSize: FS.hero, fontWeight: '800' },
    scoreOpp: { fontSize: FS.display, fontWeight: '700', color: colors.textSecondary },
    grade: { fontSize: 52, lineHeight: 58, fontWeight: '800' },
  });
}
