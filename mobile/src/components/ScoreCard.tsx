import React, { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import TickNumber from './TickNumber';
import { useThemeMode } from '../context/ThemeModeContext';
import { SCORE_CARD, scoreCardSizes, type ScoreCardView } from '../lib/scoreCard';
import { fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE score card (twin of web-next/src/components/ui/ScoreCard.tsx; facts in lib/scoreCard.ts). Every place that draws a fantasy
 * matchup uses it: Today, the Matchup screen, Fantasy Sim home (solo and friends leagues). It is content, not a container: the caller
 * puts it in its own glass card and adds what belongs to that page under it.
 *
 * Top line: the week (15) left, the caller's status or time (14, muted) right. Then two halves: the crest at each outer edge, the big
 * score toward the middle (the leader in primary text, the other side muted, equal scores both primary), the team name under the crest
 * (wraps, never cut) and the record. Then an 8 high bar split at the win chance (accent for you, neutral for them) and a line with
 * "57% to win" and what the scores are ("Projected", "Live", "Final"). No win chance: no bar and no number. Red is never used.
 * Narrow phones get a smaller score and crest (`scoreCardSizes`).
 */
export interface ScoreCardSide {
  name: string;
  /** 13 muted line under the name (the record). */
  record?: string | null;
  /** The crest at the given size; wrap it in the tap target that opens the team sheet. */
  crest: (size: number) => ReactNode;
  /** Wraps the name and record in the tap target that opens the same team sheet. Plain text when absent. */
  wrapName?: (content: ReactNode) => ReactNode;
}

export interface ScoreCardTestIDs {
  root?: string;
  mine?: string;
  theirs?: string;
  score?: string;
  oppScore?: string;
  bar?: string;
  win?: string;
  toggle?: string;
  week?: string;
  status?: string;
}

function Half({ side, score, primary, end, crest, size, testID, scoreTestID }: { side: ScoreCardSide; score: string | null; primary: boolean; end: boolean; crest: number; size: number; testID?: string; scoreTestID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const text = (
    <View style={[styles.text, end && styles.textEnd]}>
      <AppText style={[styles.name, end && styles.alignEnd]}>{side.name}</AppText>
      {side.record ? <AppText style={[styles.record, end && styles.alignEnd]}>{side.record}</AppText> : null}
    </View>
  );
  const crestNode = <View style={[styles.crest, { height: crest }]}>{side.crest(crest)}</View>;
  return (
    <View style={[styles.half, end && styles.halfEnd]} testID={testID}>
      <View style={[styles.faceRow, end && styles.faceRowEnd]}>
        {end ? null : crestNode}
        <View style={styles.scoreSlot}>
          {score != null ? (
            <TickNumber value={Number(score)} style={[styles.score, { fontSize: size, color: primary ? colors.textPrimary : colors.textTertiary }, end ? styles.alignStart : styles.alignEnd]} numberOfLines={1} testID={scoreTestID} />
          ) : null}
        </View>
        {end ? crestNode : null}
      </View>
      {side.wrapName ? side.wrapName(text) : text}
    </View>
  );
}

export default function ScoreCard({
  view,
  mine,
  theirs,
  emptyText,
  noWinText,
  expanded,
  onToggle,
  testIDs = {},
}: {
  view: ScoreCardView;
  mine: ScoreCardSide;
  theirs: ScoreCardSide;
  /** Said under the crests when neither score exists yet ("Games have not started"). */
  emptyText?: string;
  /** Said on the bottom line when there is no win chance ("Win chance not modeled"); nothing when absent. */
  noWinText?: string;
  /** With `onToggle` the bottom line is one button (a chevron shows it opens details). */
  expanded?: boolean;
  onToggle?: () => void;
  testIDs?: ScoreCardTestIDs;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const sizes = scoreCardSizes(width);
  const hasScores = view.mine != null && view.theirs != null;
  const mineLeads = view.leader === 'mine' || view.leader === 'even';
  const theirsLeads = view.leader === 'theirs' || view.leader === 'even';
  const winText = view.winText ?? noWinText ?? null;
  const bottomLeft = (
    <View style={styles.winRow} testID={testIDs.win}>
      <AppText style={[styles.win, { color: view.winText ? colors.accent : colors.textTertiary }]}>{winText}</AppText>
      {onToggle ? <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} /> : null}
    </View>
  );
  const bottomRight = view.basisLabel ? <AppText style={styles.status}>{view.basisLabel}</AppText> : null;
  return (
    <View style={styles.root} accessible={false} accessibilityLabel={view.label} testID={testIDs.root ?? 'score-card'}>
      <View style={styles.top}>
        <AppText style={styles.week} testID={testIDs.week}>{view.week}</AppText>
        {view.status ? <AppText style={styles.status} testID={testIDs.status}>{view.status}</AppText> : null}
      </View>
      <View style={styles.halves}>
        <Half side={mine} score={view.mine} primary={mineLeads} end={false} crest={sizes.crest} size={sizes.score} testID={testIDs.mine} scoreTestID={testIDs.score} />
        <Half side={theirs} score={view.theirs} primary={theirsLeads} end crest={sizes.crest} size={sizes.score} testID={testIDs.theirs} scoreTestID={testIDs.oppScore} />
      </View>
      {hasScores || !emptyText ? null : <AppText style={styles.empty} testID={testIDs.score}>{emptyText}</AppText>}
      {view.pct != null ? (
        <View style={styles.track} accessibilityRole="image" accessibilityLabel={`Win chance ${view.pct}%`} testID={testIDs.bar}>
          <View style={[styles.fill, { width: `${view.pct}%` }]} />
        </View>
      ) : null}
      {onToggle ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === true }} accessibilityLabel={[view.winText ?? noWinText, view.basisLabel].filter(Boolean).join('. ')} onPress={onToggle} style={styles.bottomButton} testID={testIDs.toggle}>
          {bottomLeft}
          {bottomRight}
        </Pressable>
      ) : winText || bottomRight ? (
        <View style={styles.bottom}>
          {bottomLeft}
          {bottomRight}
        </View>
      ) : null}
    </View>
  );
}

/** The Matchup screen's headline: 22 bold ("You lead by 8.6") and the rest of the sentence on its own 15 line. */
export function ScoreHeadline({ title, detail, testID }: { title: string; detail?: string | null; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.headline} testID={testID}>
      <AppText style={styles.headlineTitle} accessibilityRole="header">{title}</AppText>
      {detail ? <AppText style={styles.headlineDetail}>{detail}</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { width: '100%', maxWidth: SCORE_CARD.maxWidth, alignSelf: 'center', gap: spacing.md },
    top: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
    week: { fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    status: { fontSize: FS.bodySm, color: colors.textTertiary, flexShrink: 1, textAlign: 'right' },
    halves: { flexDirection: 'row', gap: spacing.xs },
    half: { flex: 1, minWidth: 0, gap: spacing.xs, alignItems: 'flex-start' },
    halfEnd: { alignItems: 'flex-end' },
    faceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'stretch' },
    faceRowEnd: {},
    crest: { flexShrink: 0, justifyContent: 'center' },
    scoreSlot: { flex: 1, minWidth: 0 },
    score: { fontWeight: fontWeights.bold, fontVariant: ['tabular-nums'] },
    alignEnd: { textAlign: 'right' },
    alignStart: { textAlign: 'left' },
    text: { alignSelf: 'stretch', gap: 2 },
    textEnd: { alignItems: 'flex-end' },
    name: { fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    record: { fontSize: FS.label, color: colors.textTertiary },
    empty: { fontSize: FS.bodySm, color: colors.textTertiary, textAlign: 'center' },
    track: { height: SCORE_CARD.bar, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.glassInset },
    fill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.accent },
    bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    bottomButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 44 },
    winRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    win: { fontSize: FS.body, fontWeight: fontWeights.semibold },
    headline: { gap: spacing.xs },
    headlineTitle: { fontSize: SCORE_CARD.headline, fontWeight: fontWeights.bold, color: colors.textPrimary },
    headlineDetail: { fontSize: FS.body, color: colors.textSecondary },
  });
}
