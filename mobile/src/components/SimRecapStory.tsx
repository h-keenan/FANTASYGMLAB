import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';
import Button from './Button';
import StoryCarousel, { type StoryPage } from './StoryCarousel';
import { SimWeekRecapView } from './SimGameRecap';
import { SimAwardsList, SimRivalryCard } from './SimArcParts';
import { SimGameDayRows } from './SimGameDay';
import { api } from '../lib/api';
import CircularProgressRing from './CircularProgressRing';
import { Confetti, MotionIn } from './Motion';
import TickNumber from './TickNumber';
import { SimOpenersProvider, SimPlayerChip, SimPlayerLine, SimToneBadge, createSimStyles, type SimCtx } from './SimGameParts';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { SimTeamIdentity, SimTeamLogo } from './SimTeamIdentity';
import { SimFaceTile, SimFeedSheet } from './SimHomeParts';
import { SimMatchupSheet } from './SimGameLeague';
import { simTransactionFeedItem, type SimFeedItem } from '../lib/simHomeView';
import RecapCard from './RecapCard';
import { Icon } from './Icon';
import PressableScale from './PressableScale';
import { recapCardModel, recapRowsFromItems } from '../lib/recapCard';
import TrophyIcon from './TrophyIcon';
import { SimAchievementBadge, useAchievementColor } from './SimAchievements';
import { simAchievementDate, simRecapAchievementModel } from '../lib/simAchievements';
import { useThemeMode } from '../context/ThemeModeContext';
import { simGradeOf } from '../lib/simGrade';
import { simFmtPts, simPlayoffRoundLabel, simTeamNameMap, type SimArc, type SimGamePlayer, type SimRecapScore, type SimWeekRecap } from '../lib/simGame';
import { simShowsProjections } from '../lib/simSource';
import { positionColor, spacing, FS, radii } from '../theme';
import {
  STORY_ITEMS,
  simLeagueHighlights,
  simNextWeekModel,
  simPositionTotals,
  simRecapInjuryModel,
  simMovementText,
  simRecapOutcome,
  simRecapPageKeys,
  simRecapStoryActions,
  simRecapPageTitle,
  simRecapStandingsModel,
  type SimStandingsRow,
  simRecapProj,
  simRecapHeroModel,
  simRecapMoveLines,
  simRecapResultModel,
  simRecapSeasonModel,
  simTopStarters,
  type SimRecapFacts,
  type SimRecapOutcome,
  type SimRecapPageKey,
} from '../lib/simRecapStory';
import { recapSubLines } from '../lib/simAutosub';
import { crestSeatByName } from '../lib/simCrest';

const KICKER: Record<SimRecapPageKey, string> = {
  result: 'Result',
  achievements: 'Achievement unlocked',
  awards: 'Weekly awards',
  matchup: 'Matchup breakdown',
  injuries: 'Injuries and lineup',
  league: 'Around the league',
  standings: 'Standings',
  season: 'Season complete',
  next: 'Next week',
};

/** The Grade stat, only when the player carries a letter grade: a chip with a label and no value is never rendered. */
const gradeStat = (player: SimGamePlayer | null | undefined) => {
  const grade = simGradeOf(player);
  return grade ? [{ key: 'ovr', label: 'Grade', value: '', grade }] : [];
};

function createStyles() {
  return StyleSheet.create({
    hero: { flex: 1, minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    heroCompact: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md },
    versus: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'stretch' },
    fact: { borderRadius: radii.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderLeftWidth: 3 },
    standing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: spacing.sm, borderRadius: radii.sm, borderLeftWidth: 3, borderLeftColor: 'transparent' },
    cut: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 2 },
    cutLine: { flex: 1, height: 0, borderTopWidth: 1, borderStyle: 'dashed' },
    chip: { flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 5 },
    lowest: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
  });
}
const styles = createStyles();

// These live at module level on purpose. They used to be defined inside SimWeekRecapStory, so every render of the story
// (the game screen hands it a new `ctx` after any change, the rivalry fetch lands, a page is tapped) gave each of them a
// NEW identity: React unmounted and remounted every page under them, which replayed the entrance fades, the confetti and
// the score count-up (the glitch when the recap opens and when the score animates).
function RecapHeroZone({ compact = false, children }: { tone?: string; compact?: boolean; children: ReactNode }) {
  return <View style={compact ? styles.heroCompact : styles.hero}>{children}</View>;
}

function RecapHero({ value, caption, color }: { value: ReactNode; caption?: string; color?: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      {typeof value === 'string' ? <AppText style={{ fontSize: 56, lineHeight: 62, fontWeight: '800', color: color ?? colors.textPrimary, fontVariant: ['tabular-nums'] }}>{value}</AppText> : value}
      {caption ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{caption}</AppText> : null}
    </View>
  );
}

function RecapFact({ label, children, accent }: { label: string; children: ReactNode; accent?: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={[common.rowBetween, styles.fact, { borderLeftColor: accent ?? colors.border, backgroundColor: colors.backgroundElevated ?? 'transparent' }]}>
      <AppText style={[common.muted, { fontWeight: '800' }]}>{label}</AppText>
      <AppText style={[common.bodyStrong, { flexShrink: 1, textAlign: 'right' }]}>{children}</AppText>
    </View>
  );
}

function RecapResultChip({ text, tone, testID }: { text: string; tone: 'success' | 'muted' | 'warning'; testID?: string }) {
  const { colors } = useThemeMode();
  const c = tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : colors.textSecondary;
  return (
    <View style={{ paddingVertical: 5 }}>
      <AppText style={{ color: c, fontSize: FS.label, fontWeight: '800' }} testID={testID}>{text}</AppText>
    </View>
  );
}

function RecapTeam({ name, seat }: { name: string; seat?: string | null }) {
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
      <SimTeamIdentity name={name} seat={seat} size="hero" stacked bold={false} fontSize={13} />
    </View>
  );
}

/** The score of the week: fixed digits (tabular) that roll up from 0 on the UI thread, once. Reduced motion: the final number. The layout is the final number's from the first frame. */
function RecapScore({ value, countKey, color, testID }: { value: number; countKey: string; color: string; testID?: string }) {
  return <TickNumber variant="roll" countKey={countKey} value={value} decimals={1} testID={testID} style={{ fontSize: FS.hero, fontWeight: '800', color }} />;
}

/** The lowest scorer: the same row as the top performers (face, "I. McMahon", points), no projection column when there is no projection. */
function RecapLowestScorer({ label, accent, p, proj, onOpen }: { label: string; accent: string; p: { name: string; pts: number; player: SimGamePlayer | null }; /** His projection for the week when the server sent one; null leaves the line out. */ proj: number | null; onOpen: (player: SimGamePlayer) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const player = p.player;
  if (!player) return <RecapFact label={label} accent={accent}>{`${shortPlayerName(p.name)} · ${simFmtPts(p.pts)}`}</RecapFact>;
  const meta = [player.pos, player.team].filter(Boolean).join(' · ');
  return (
    <MotionIn>
      <AppText style={[common.muted, { fontWeight: '800', color: accent }]}>{label}</AppText>
      <View style={[styles.lowest, { borderColor: colors.border, backgroundColor: colors.surface }]} testID="recap-lowest-scorer">
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* "I. McMahon": the short name is drawn, the tap still opens the real player. */}
          <SimFaceTile player={{ ...player, name: shortPlayerName(player.name) }} size={44} row meta={meta} onOpen={() => onOpen(player)} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <AppText style={{ fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] }}>{simFmtPts(p.pts)}</AppText>
          {proj != null ? <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{`Proj ${simFmtPts(proj)}`}</AppText> : null}
        </View>
      </View>
    </MotionIn>
  );
}

export function recapFacts(recap: SimWeekRecap, ctx: SimCtx): SimRecapFacts {
  const g = ctx.game;
  const names = simTeamNameMap([...(recap.standings ?? []).map((r) => ({ team_id: r.team_id, name: r.name })), ...(g.you ? [{ team_id: g.you.team_id, name: g.you.name }] : [])]);
  const tw = g.this_week;
  return {
    youId: g.you?.team_id ?? null,
    names,
    lineupWarnings: g.pending?.lineup_warnings ?? 0,
    offers: g.pending?.inbox ?? 0,
    nextOpponent: tw?.opponent?.name ?? null,
    nextProjection: tw && !tw.bye ? { yours: tw.your_projection, theirs: tw.opponent_projection } : null,
    tradeDeadlineWeek: g.trade_deadline_week,
    playoffTeams: g.settings.playoff_teams,
    week: g.week,
  };
}

/** The weekly recap as a story: Result, Matchup, Injuries and lineup, Around the league, Next week. Twin of web-next/src/components/SimRecapStory.tsx. */
export default function SimWeekRecapStory({
  recap,
  index,
  total,
  ctx: outerCtx,
  onNext,
  onClose,
  onFixLineup,
}: {
  recap: SimWeekRecap;
  index: number;
  total: number;
  ctx: SimCtx;
  onNext: () => void;
  onClose: () => void;
  onFixLineup: () => void;
}) {
  const { colors, isDark } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  // A player tapped on a page opens INSIDE the story's own Modal (a layer above the page, lib/nestedLayers.ts), never as a second
  // top-level pop-up: that one hid the story (iOS shows one Modal at a time), so the recap vanished, the player card came up and the
  // recap came back (a flash, and the page state was rebuilt). Here the page never moves; closing the card shows the same page.
  const [recapPlayer, setRecapPlayer] = useState<SimGamePlayer | null>(null);
  const [recapTeam, setRecapTeam] = useState<string | null>(null);
  const ctx = useMemo<SimCtx>(
    () => ({
      ...outerCtx,
      ...(outerCtx.renderPlayerSheet ? { openPlayer: setRecapPlayer } : null),
      ...(outerCtx.renderTeamSheet ? { openTeam: setRecapTeam } : null),
    }),
    [outerCtx],
  );
  const [detail, setDetail] = useState(false);
  const [fullTable, setFullTable] = useState(false);
  // The "Around the league" rows open what they summarize: a game (matchup sheet) or a trade (story sheet); a claim opens the player.
  const [leagueOpen, setLeagueOpen] = useState<{ kind: 'game'; g: SimRecapScore } | { kind: 'story'; item: SimFeedItem } | null>(null);
  // The next recap starts on its own story, not in the full details or a sheet left open on the one before. Web twin.
  const [seenRecap, setSeenRecap] = useState(`${index}:${recap.week}`);
  if (seenRecap !== `${index}:${recap.week}`) {
    setSeenRecap(`${index}:${recap.week}`);
    setDetail(false);
    setFullTable(false);
    setLeagueOpen(null);
    setRecapPlayer(null);
    setRecapTeam(null);
  }
  // The rivalry badge reads the head-to-head the engine records; Home carries it. Best effort: the awards page works without it.
  const [arcForRivalry, setArcForRivalry] = useState<SimArc | null>(null);
  const wantsRivalry = (recap.awards ?? []).length > 0;
  useEffect(() => {
    if (!wantsRivalry) return undefined;
    let cancelled = false;
    Promise.resolve(api.getSimHome(ctx.gameId))
      .then((body) => {
        if (!cancelled && body && !body.reason && body.arc) setArcForRivalry(body.arc);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [wantsRivalry, ctx.gameId, recap.week]);
  const facts = useMemo(() => recapFacts(recap, ctx), [recap, ctx]);
  const keys = useMemo(() => simRecapPageKeys(recap, facts), [recap, facts]);
  const last = index + 1 >= total;
  // Advance (button) vs dismiss (X, swipe down, Back): dismiss closes the whole flow, never shows the next recap.
  const actions = simRecapStoryActions(last, { onNext, onClose });
  const title = recap.kind === 'playoff' ? `${simPlayoffRoundLabel(recap.week, ctx.game.settings)} recap` : `Week ${recap.week} recap`;

  // Hooks stay above the early return: "Full details" must not change how many run.
  const colorOf = useAchievementColor();

  if (detail) {
    return (
      <SimOpenersProvider ctx={ctx}>
        <SimWeekRecapView recap={recap} index={index} total={total} ctx={ctx} onNext={onNext} onClose={onClose} />
        {recapTeam ? outerCtx.renderTeamSheet?.(recapTeam, () => setRecapTeam(null), actions.dismiss) ?? null : null}
        {recapPlayer ? outerCtx.renderPlayerSheet?.(recapPlayer, () => setRecapPlayer(null), actions.dismiss) ?? null : null}
      </SimOpenersProvider>
    );
  }

  const finishLabel = !last ? 'Next round' : recap.season_complete ? (ctx.game.status === 'offseason' ? 'Go to the offseason' : ctx.game.settings.mode === 'dynasty' ? 'See your dynasty review' : 'See your final grade') : 'Back to your team';
  const finish = (
    <>
      <Button label={finishLabel} onPress={actions.finish} />
      <Button label="Full details" variant="ghost" onPress={() => setDetail(true)} />
    </>
  );
  const result = simRecapResultModel(recap);
  const outcome = simRecapOutcome(recap, facts.youId);
  const game = recap.your_game;
  const scoreKey = `recap-${ctx.gameId}-${recap.week}-${recap.kind}`;
  const lowestId = result.kind === 'game' ? result.worst?.player?.id : undefined;
  const lowestProj = lowestId ? simRecapProj(game?.starters.find((st) => st.player?.id === lowestId) ?? { proj: null }) : null;
  const youName = (facts.youId && facts.names[facts.youId]) || ctx.game.you?.name || 'You';
  const toneColor = (t: SimRecapOutcome['tone']) => (t === 'muted' ? colors.textSecondary : colors[t]);
  const tc = toneColor(outcome.tone);
  const gold = colors.premium;

  const standingsList = (rows: SimStandingsRow[], spots: number) => (
    <View accessibilityLabel="Standings">
      {rows.map((r, i) => {
        const moveColor = r.delta == null || r.delta === 0 ? colors.textTertiary : r.delta > 0 ? colors.success : colors.warning;
        const edge = r.status === 'out' ? 'transparent' : r.status === 'bubble' ? colors.warning : colors.success;
        return (
          <React.Fragment key={r.teamId}>
            <PressableScale onPress={() => ctx.openTeam(r.teamId)} accessibilityRole="button" accessibilityLabel={`${r.name}${r.isYou ? ' (you)' : ''}, rank ${r.rank}, ${r.record}. Open team`} style={[styles.standing, { minHeight: 44, borderLeftColor: edge, opacity: r.status === 'out' && !r.isYou ? 0.62 : 1 }, r.isYou && { backgroundColor: colors.accent + '24' }]} testID="recap-standing-row">
              <AppText style={[common.muted, { width: 24, textAlign: 'center', fontWeight: '800' }]}>{r.rank}</AppText>
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 }}>
                <SimTeamIdentity name={r.name} seat={r.teamId} size="row" isYou={r.isYou} bold={r.isYou} fontSize={14} />
                {r.status === 'bubble' ? <SimToneBadge label="Bubble" tone="warning" /> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText style={{ fontSize: FS.label, fontWeight: '700', color: colors.textPrimary }}>{r.record}</AppText>
                <AppText style={[common.muted, { fontSize: FS.caption }]}>{`${simFmtPts(r.pf)} PF`}</AppText>
              </View>
              <AppText style={{ minWidth: 36, textAlign: 'right', fontSize: FS.label, fontWeight: '800', color: moveColor }}>{simMovementText(r.delta)}</AppText>
              <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
            </PressableScale>
            {spots > 0 && r.rank === spots && rows[i + 1] ? (
              <View style={styles.cut} accessibilityLabel="Playoff cut line">
                <View style={[styles.cutLine, { borderColor: colors.warning }]} />
                <AppText style={[common.muted, { color: colors.warning, fontWeight: '800', fontSize: FS.caption }]}>Playoff cut</AppText>
                <View style={[styles.cutLine, { borderColor: colors.warning }]} />
              </View>
            ) : null}
          </React.Fragment>
        );
      })}
    </View>
  );

  const pageFor = (key: SimRecapPageKey): ReactNode => {
    if (key === 'result') {
      const heroModel = simRecapHeroModel(recap, facts.youId);
      return (
        <>
          <RecapHeroZone tone={tc} compact={result.kind === 'game'}>
            <Confetti wonTitle={outcome.celebrate} />
            {outcome.trophy ? (
              <MotionIn>
                <TrophyIcon size={outcome.celebrate ? 88 : 64} color={outcome.celebrate || outcome.variant === 'runner_up' ? gold : tc} label={outcome.headline} />
              </MotionIn>
            ) : null}
            {/* A plain regular-season week has no headline word: the chip below says win or loss once. Playoff rounds and byes keep theirs. */}
            {!heroModel || outcome.trophy ? (
              <MotionIn>
                <AppText style={{ fontSize: FS.hero, lineHeight: 48, fontWeight: '800', color: tc, textAlign: 'center' }} testID="recap-headline">{outcome.headline}</AppText>
              </MotionIn>
            ) : null}
            {outcome.sub && (!heroModel || outcome.trophy) ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{outcome.sub}</AppText> : null}
            {heroModel && result.kind === 'game' ? (
              <>
                <View style={styles.versus} accessible accessibilityLabel={`${youName} ${simFmtPts(result.yours)}, ${result.opponent} ${simFmtPts(result.theirs)}`}>
                  <RecapTeam name={youName} seat={facts.youId} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <RecapScore value={result.yours} countKey={`${scoreKey}-you`} color={colors.textPrimary} testID="recap-score-you" />
                    <AppText style={common.muted}>-</AppText>
                    <RecapScore value={result.theirs} countKey={`${scoreKey}-them`} color={colors.textSecondary} />
                  </View>
                  <RecapTeam name={result.opponent} seat={crestSeatByName(facts.names, result.opponent)} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm }}>
                  <RecapResultChip text={heroModel.chip.label} tone={heroModel.chip.tone} testID="recap-result-chip" />
                  {heroModel.move ? <RecapResultChip text={heroModel.move.text} tone={heroModel.move.tone} testID="recap-move-chip" /> : null}
                </View>
                {heroModel.context ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]} testID="recap-context">{heroModel.context}</AppText> : null}
                {simRecapMoveLines(recap).map((line) => <AppText key={line} style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]} testID="recap-move-line">{line}</AppText>)}
              </>
            ) : null}
          </RecapHeroZone>
          {result.kind === 'game' ? (
            <View style={{ gap: 8 }}>
              <SimGameDayRows recap={recap} ctx={ctx} youName={youName} inHero />
              {result.worst ? <RecapLowestScorer label="Lowest scorer" accent={colors.warning} p={result.worst} proj={lowestProj} onOpen={ctx.openPlayer} /> : null}
            </View>
          ) : null}
        </>
      );
    }
    if (key === 'awards') {
      return (
        <>
          <RecapHeroZone tone={colors.premium} compact>
            <AppText style={{ fontSize: FS.hero, lineHeight: 48, fontWeight: '800', color: colors.premium, textAlign: 'center' }} testID="recap-awards-headline">{`Week ${recap.week} awards`}</AppText>
          </RecapHeroZone>
          <SimAwardsList awards={recap.awards ?? []} youId={facts.youId} onOpenPlayer={ctx.openPlayer} />
          {arcForRivalry ? <SimRivalryCard arc={arcForRivalry} youName={youName} youId={facts.youId} /> : null}
        </>
      );
    }
    if (key === 'achievements') {
      const m = simRecapAchievementModel(recap.achievements);
      if (!m) return null;
      const hero = m.items[0];
      const mc = m.tone === 'muted' ? colors.textSecondary : colors[m.tone];
      return (
        <>
          <RecapHeroZone tone={mc}>
            <Confetti wonTitle={m.celebrate} />
            {m.trophy ? (
              <MotionIn>
                <TrophyIcon size={m.celebrate ? 88 : 64} color={mc} label={m.headline} />
              </MotionIn>
            ) : hero ? (
              <MotionIn>
                <SimAchievementBadge a={hero} size={64} />
              </MotionIn>
            ) : null}
            <AppText style={[common.muted, { fontWeight: '800', textAlign: 'center' }]}>{m.eyebrow}</AppText>
            <MotionIn>
              <AppText style={{ fontSize: FS.title, lineHeight: 30, fontWeight: '800', color: mc, textAlign: 'center' }} testID="recap-achievement-headline">{m.headline}</AppText>
            </MotionIn>
            {m.sub ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{m.sub}</AppText> : null}
          </RecapHeroZone>
          <View style={{ gap: 8 }}>
            {m.items.slice(1, 1 + STORY_ITEMS).map((a, i, rows) => (
              <MotionIn key={a.id} index={i} count={rows.length}>
                <View style={[common.rowBetween, styles.fact, { borderLeftColor: colorOf(a), backgroundColor: colors.backgroundElevated ?? 'transparent' }]}>
                  <View style={[common.row, { flex: 1, minWidth: 0 }]}>
                    <SimAchievementBadge a={a} size={28} />
                    <AppText style={[common.bodyStrong, { flexShrink: 1 }]}>{a.name}</AppText>
                  </View>
                  <AppText style={common.muted}>{simAchievementDate(a)}</AppText>
                </View>
              </MotionIn>
            ))}
            {m.banners.slice(0, 2).map((b) => (
              <RecapFact key={b.kind} label={b.headline} accent={colorOf({ rarity: 'common', tone: b.tone, unlocked: true })}>{b.sub}</RecapFact>
            ))}
          </View>
        </>
      );
    }
    if (key === 'matchup' && game) {
      const totals = simPositionTotals(game.starters);
      const top = simTopStarters(game.starters);
      return (
        <>
          <RecapHeroZone>
            {game.efficiency != null ? (
              <CircularProgressRing percent={Math.round(game.efficiency * 100)} size={96} strokeWidth={6} color={colors.accent} valueLabel={`${Math.round(game.efficiency * 100)}%`} />
            ) : (
              <RecapHero value={simFmtPts(game.your_pts)} color={colors.accent} />
            )}
            <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{game.optimal_pts != null ? 'Lineup efficiency' : 'Your lineup'}</AppText>
            <View style={[common.wrapRow, { justifyContent: 'center' }]} accessibilityLabel="Points by position">
              {totals.map((t) => {
                const c = positionColor(t.pos, isDark);
                return (
                  <View key={t.pos} style={[styles.chip, { borderColor: `${c}66`, backgroundColor: `${c}24` }]}>
                    <AppText style={{ color: c, fontWeight: '800', fontSize: FS.caption }}>{t.pos}</AppText>
                    <AppText style={common.bodyStrong}>{simFmtPts(t.pts)}</AppText>
                  </View>
                );
              })}
            </View>
          </RecapHeroZone>
          <View>
            {top.map((s, i) => (
              <MotionIn key={`${s.slot}-${i}`} index={i} count={top.length}>
                <SimPlayerLine
                  player={s.player!}
                  stats={[
                    { key: 'pts', label: 'Pts', value: simFmtPts(s.pts), tone: simRecapProj(s) != null && s.pts >= simRecapProj(s)! ? 'success' : undefined },
                    ...(simShowsProjections(ctx.caps) ? [{ key: 'proj', label: 'Proj', value: simFmtPts(simRecapProj(s)) }] : []),
                    ...gradeStat(s.player),
                  ]}
                  onOpen={ctx.openPlayer}
                />
              </MotionIn>
            ))}
          </View>
        </>
      );
    }
    if (key === 'injuries') {
      const m = simRecapInjuryModel(recap);
      const subCount = recapSubLines(recap.your_game?.starters ?? []).length;
      const subOnly = m.yours === 0 && m.items.length === 0 && facts.lineupWarnings === 0 && subCount > 0;  // nothing hurt, nothing to fix: the page is about the autosub
      const hero = subOnly ? `${subCount}` : m.yours > 0 ? `${m.yours}` : m.items.length > 0 ? `${m.items.length} hurt` : `${facts.lineupWarnings}`;
      const bad = m.yours > 0 || facts.lineupWarnings > 0;
      return (
        <>
          <RecapHeroZone tone={bad ? colors.warning : colors.accent}>
            <RecapHero value={hero} caption={subOnly ? (subCount === 1 ? 'autosub filled a spot' : 'autosubs filled spots') : m.yours > 0 ? 'of your players got hurt' : m.items.length > 0 ? 'injuries around the league' : 'lineup issues to fix'} color={bad ? colors.warning : undefined} />
          </RecapHeroZone>
          <View style={{ gap: 8 }}>
            {m.items.map((inj, i) => (
              <MotionIn key={i} index={i} count={m.items.length}>
                {/* ONE marker per player: the chip says OUT, the trailing text only how long. */}
                <View style={[common.rowBetween, styles.fact, { borderLeftColor: inj.is_yours ? colors.warning : colors.border, backgroundColor: colors.backgroundElevated ?? 'transparent' }]}>
                  <View style={common.grow}>
                    <SimPlayerChip player={{ ...inj.player, status: 'out', out_weeks: inj.weeks, injury: inj.injury }} onOpen={ctx.openPlayer} />
                  </View>
                  <AppText style={[common.bodyStrong, { color: inj.is_yours ? colors.warning : colors.textSecondary }]}>{inj.detail}</AppText>
                </View>
              </MotionIn>
            ))}
          </View>
          {m.zeroStarters.length > 0 ? <AppText style={[common.body, { textAlign: 'center', color: colors.warning }]}>{`${m.zeroStarters.map((z) => `${z.name} (${z.flag})`).slice(0, 3).join(', ')} scored 0.`}</AppText> : null}
          {recapSubLines(recap.your_game?.starters ?? []).map((line) => <AppText key={line} style={[common.bodyStrong, { textAlign: 'center', color: colors.success }]} testID="story-sub-line">{line}</AppText>)}
          {facts.lineupWarnings > 0 && (m.yours > 0 || m.items.length > 0) ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.warning }]}>{`${facts.lineupWarnings} lineup issue${facts.lineupWarnings === 1 ? '' : 's'} for next week.`}</AppText> : null}
        </>
      );
    }
    if (key === 'league') {
      const h = simLeagueHighlights(recap, facts.names);
      return (
        <>
          <RecapHeroZone tone={colors.success}>
            {h.hero?.value ? <RecapHero value={<TickNumber variant="roll" countKey={`${scoreKey}-top`} value={Number(h.hero.value)} decimals={1} style={{ fontSize: FS.hero, fontWeight: '800', color: colors.success }} />} caption={h.hero?.who ? `Top score: ${h.hero.who}` : undefined} color={colors.success} /> : null}
            {h.hero?.who ? <SimTeamLogo name={h.hero.who} seat={crestSeatByName(facts.names, h.hero.who)} size="card" /> : null}
          </RecapHeroZone>
          <RecapCard
            model={recapCardModel({
              kicker: 'Around the league',
              rows: recapRowsFromItems(
                h.items.map((it) => {
                  const base = { ...it, tone: it.key === 'closest' || it.key === 'blowout' ? ('warning' as const) : undefined };
                  if (it.game) {
                    const g = it.game;
                    return { ...base, onOpen: () => setLeagueOpen({ kind: 'game', g }), openLabel: `${it.label}. ${it.detail}. Open matchup` };
                  }
                  if (it.trade) {
                    const item = simTransactionFeedItem(it.trade, 0, facts.names);
                    return { ...base, onOpen: () => setLeagueOpen({ kind: 'story', item }), openLabel: `${it.label}. ${it.detail}. Open trade` };
                  }
                  if (it.claim) {
                    const player = it.claim.add;
                    return { ...base, onOpen: () => ctx.openPlayer(player), openLabel: `${it.label}. ${it.detail}. Open ${player.name}` };
                  }
                  return base;
                }),
              ),
            })}
          />
          <HoldWhileClosing>{leagueOpen?.kind === 'game' ? <SimMatchupSheet g={leagueOpen.g} names={facts.names} youId={facts.youId ?? undefined} week={recap.week} label={`Week ${recap.week}`} onClose={() => setLeagueOpen(null)} /> : null}</HoldWhileClosing>
          <HoldWhileClosing>{leagueOpen?.kind === 'story' ? <SimFeedSheet item={leagueOpen.item} names={facts.names} onOpenPlayer={ctx.openPlayer} onClose={() => setLeagueOpen(null)} /> : null}</HoldWhileClosing>
        </>
      );
    }
    if (key === 'standings') {
      const m = simRecapStandingsModel(recap, facts);
      const you = m.you;
      if (fullTable) {
        return (
          <>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{standingsList(m.rows, m.spots)}</ScrollView>
            <Button label="Back to summary" variant="secondary" onPress={() => setFullTable(false)} />
          </>
        );
      }
      return (
        <>
          <RecapHeroZone tone={you && you.seed != null ? colors.success : colors.accent}>
            <RecapHero value={you ? you.rank : ''} caption={m.caption || undefined} color={you && you.seed != null ? colors.success : undefined} />
          </RecapHeroZone>
          {standingsList(m.compact, m.spots)}
          {m.rows.length > m.compact.length ? <Button label="Full standings" variant="secondary" onPress={() => setFullTable(true)} /> : null}
        </>
      );
    }
    if (key === 'season') {
      const m = simRecapSeasonModel(recap, facts);
      return (
        <>
          <RecapHeroZone tone={m.youChampion || outcome.variant === 'runner_up' ? gold : colors.accent}>
            <MotionIn>
              <TrophyIcon size={72} color={gold} />
            </MotionIn>
            <AppText style={[common.muted, { fontWeight: '800' }]}>{m.youChampion ? 'Your finish' : 'Champion'}</AppText>
            <AppText style={{ fontSize: FS.display, lineHeight: 42, fontWeight: '800', color: m.youChampion ? gold : colors.textPrimary, textAlign: 'center' }} testID="season-headline">{m.youChampion ? 'Champions' : m.championName ?? 'Season complete'}</AppText>
            {m.championName && !m.youChampion ? <SimTeamLogo name={m.championName} seat={crestSeatByName(facts.names, m.championName)} size="card" label /> : null}
            <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{m.youChampion ? `${youName} won it all.` : `You finished ${m.finish}.`}</AppText>
          </RecapHeroZone>
          <RecapCard model={recapCardModel({ kicker: 'Season complete', rows: recapRowsFromItems(m.items) })} />
        </>
      );
    }
    if (key === 'next') {
      const n = simNextWeekModel(recap, facts);
      return (
        <>
          <RecapHeroZone>
            {n.opponent ? <SimTeamLogo name={n.opponent} seat={crestSeatByName(facts.names, n.opponent)} size="hero" /> : null}
            <RecapHero value={n.opponent ?? `Week ${n.week ?? ''}`} caption={n.week != null ? `Week ${n.week}${n.opponent ? ' opponent' : ''}` : undefined} />
            {n.yours != null && n.theirs != null ? <AppText style={[common.bodyStrong, { textAlign: 'center', fontSize: FS.titleSm }]}>{`${simFmtPts(n.yours)} proj vs ${simFmtPts(n.theirs)}`}</AppText> : null}
            {n.edge ? <AppText style={[common.bodyStrong, { textAlign: 'center', color: colors.textSecondary }]}>{n.edge}</AppText> : null}
          </RecapHeroZone>
          <RecapCard model={recapCardModel({ kicker: `Week ${n.week ?? ''} plan`.trim(), rows: recapRowsFromItems(n.notes.map((note) => ({ ...note, tone: note.label === 'Lineup' ? ('warning' as const) : undefined }))) })} />
        </>
      );
    }
    return null;
  };

  const pages: StoryPage[] = keys.map((key, i) => ({
    key,
    label: `${title}${total > 1 ? ` · ${index + 1} of ${total}` : ''} · ${KICKER[key]}`,
    header: simRecapPageTitle(key, recap, { roundLabel: recap.kind === 'playoff' ? simPlayoffRoundLabel(recap.week, ctx.game.settings) : null, youId: facts.youId }),
    content: pageFor(key),
    footer:
      i === keys.length - 1 ? (
        <>
          {key === 'injuries' ? <Button label="Fix lineup" variant="secondary" onPress={onFixLineup} /> : null}
          {finish}
        </>
      ) : key === 'injuries' ? (
        <Button label="Fix lineup" variant="secondary" onPress={onFixLineup} />
      ) : undefined,
  }));
  return (
    <SimOpenersProvider ctx={ctx}>
      <StoryCarousel
        key={`${recap.week}-${recap.kind}`}
        title={title}
        pages={pages}
        onClose={actions.dismiss}
        testID="week-recap-story"
        layer={
          <>
            {recapTeam ? outerCtx.renderTeamSheet?.(recapTeam, () => setRecapTeam(null), actions.dismiss) ?? null : null}
            {recapPlayer ? outerCtx.renderPlayerSheet?.(recapPlayer, () => setRecapPlayer(null), actions.dismiss) ?? null : null}
          </>
        }
      />
    </SimOpenersProvider>
  );
}
