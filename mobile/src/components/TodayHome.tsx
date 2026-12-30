import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CircularProgressRing from './CircularProgressRing';
import Delta from './Delta';
import GlassCard from './GlassCard';
import Icon from './Icon';
import OvrGauge from './OvrGauge';
import PercentileBar from './PercentileBar';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import TierGems from './TierGems';
import PhotoCard from './desk/PhotoCard';
import { GameRail } from './desk/DeskParts';
import { decisionRoute } from './TodayDoFirst';
import { useThemeMode } from '../context/ThemeModeContext';
import type { Decision } from '../lib/decisionQueue';
import type { DeskGameView } from '../lib/deskView';
import { ordinal } from '../lib/percentile';
import { tierTextLabel } from '../lib/playerTier';
import { moveGauges, projectionCaption, type LineupMeterRow, type MoveGaugeView, type OtherLeagueRow, type OutlookRow, type PlayerFacts, type StrengthRing } from '../lib/todayHome';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { todayDoFirstView } from '../lib/todayHeroView';
import { LINK_HIT_SLOP, fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The sections of the new Today, under the matchup card, in the approved picture's order: Moves, Your lineup, NFL scores,
 * Your team strength (with the long-term outlook), Your other leagues. Every part is built from the shared pieces (PhotoCard with
 * its gauges slot, OvrGauge, TierGems, Delta, PercentileBar, CircularProgressRing, GameRail, PlayerAvatarSlot, GlassCard) and
 * draws only numbers the server sent (lib/todayHome.ts): a missing number hides that gauge, nothing is filled with a zero.
 */

function useStyles() {
  const { colors, isDark } = useThemeMode();
  return { colors, isDark, styles: useMemo(() => createStyles(colors), [colors]) };
}

/** "See all" style link: 44pt target, accent text. */
function SectionLink({ label, onPress, hint }: { label: string; onPress: () => void; hint: string }) {
  const { colors } = useThemeMode();
  return (
    <PressableScale onPress={onPress} hitSlop={LINK_HIT_SLOP} accessibilityRole="link" accessibilityLabel={label} accessibilityHint={hint} style={{ minHeight: 44, justifyContent: 'center' }}>
      <AppText style={{ color: colors.accent, fontSize: FS.body, fontWeight: fontWeights.semibold }}>{label}</AppText>
    </PressableScale>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------------------------------

/** One player's gauges: the overall rating ring, his name and projection, or value and tier. Each part only when real. */
function GaugeGroup({ g, valueRow }: { g: MoveGaugeView; valueRow: boolean }) {
  const { styles } = useStyles();
  const tierLabel = tierTextLabel(g.tier);
  return (
    <View style={styles.gauge} testID="move-gauge">
      {g.ovr != null ? <OvrGauge rating={g.ovr} size="sm" /> : null}
      <View style={styles.gaugeText}>
        {g.name ? <AppText style={styles.gaugeName}>{g.name}</AppText> : null}
        {g.proj != null ? (
          <AppText style={styles.gaugeProj}>
            {g.proj} <AppText style={styles.gaugeCaption}>proj</AppText>
          </AppText>
        ) : null}
        {valueRow && g.value != null ? <AppText style={styles.gaugeProj}>Value {g.value}</AppText> : null}
        {valueRow && tierLabel ? (
          <View style={styles.tierRow}>
            <TierGems tier={g.tier} />
            <AppText style={styles.gaugeCaption}>{tierLabel}</AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const KIND_WORD: Record<string, string> = { lineup: 'Lineup', waiver: 'Waivers', injury: 'Injury', deadline: 'Trade deadline', draft: 'Draft', live_draft: 'Draft' };

function moveWord(d: Decision): string {
  if (d.primary.target === 'trade_hub') return 'Trade';
  return KIND_WORD[d.kind] ?? 'Move';
}

export function TodayMoves({
  decisions,
  facts,
  bidLine,
  leagueId,
  leagueName,
  onOpen,
  onSeeAll,
}: {
  decisions: ReadonlyArray<Decision>;
  /** The first move's suggested waiver bid ("Bid $0-$1"), when the waivers read has one. */
  bidLine?: string | null;
  facts: ReadonlyMap<string, PlayerFacts>;
  leagueId: string;
  leagueName: string;
  onOpen: (route: { name: string; params: object }) => void;
  onSeeAll: () => void;
}) {
  const { styles } = useStyles();
  const shown = decisions.slice(0, 3);
  if (shown.length === 0) return null;
  return (
    <View style={styles.section} testID="today-moves">
      <SectionHeading title="Moves" right={<SectionLink label={decisions.length > 1 ? `See all ${decisions.length}` : "See all"} hint="Opens Moves across all your leagues" onPress={onSeeAll} />} />
      <View style={styles.stack}>
        {shown.map((d, index) => {
          // The top move keeps what the old "Do this first" card said: the suggested bid and who the add covers (the cut), when the server sends them.
          const first = index === 0 ? todayDoFirstView(d, bidLine) : null;
          const bid = first?.bid ?? null;
          const covers = first?.covers ?? null;
          const swap = d.kind === 'lineup' ? d.swaps[0] : null;
          const lead = swap?.replacement ?? d.players[0] ?? null;
          const gaugePlayers = swap
            ? [swap.replacement, swap.out].filter((p): p is NonNullable<typeof p> => Boolean(p)).map((p) => ({ key: p.id ?? p.name, id: p.id, name: p.name, tier: p.tier }))
            : d.kind === 'waiver' && d.players[0]
              ? [{ key: d.players[0].id ?? d.players[0].name, id: d.players[0].id, name: d.players[0].name, tier: d.players[0].tier }]
              : [];
          // A photo with no name beside it is a guess: when the headline is about someone else ("Replace Travis Kelce" pictures the pickup), the pictured player is named on the card.
          const surname = lead?.name.trim().split(/\s+/).pop()?.toLowerCase() ?? '';
          const pictured = Boolean(lead) && !d.title.toLowerCase().includes(surname);
          const gauges = moveGauges(gaugePlayers, facts, { named: Boolean(swap) || pictured, withValue: !swap });
          const gain = swap?.gain ?? null;
          const route = decisionRoute(d, leagueId, leagueName);
          return (
            <PhotoCard
              key={d.key}
              title={d.title}
              sub={`${moveWord(d)} in ${leagueName}`}
              detail={covers ? `${d.summary}\n${covers.note}: ${shortPlayerName(covers.player.name)}` : d.summary}
              player={lead ? { id: lead.id, name: lead.name, team: lead.team, position: lead.position } : null}
              gauges={
                gauges.length > 0 || gain != null || bid ? (
                  <>
                    {gauges.map((g) => (
                      <GaugeGroup key={g.key} g={g} valueRow={!swap} />
                    ))}
                    {gain != null ? <Delta value={gain} decimals={1} label="gain" /> : null}
                    {bid ? <AppText style={styles.bid}>{bid.value} <AppText style={styles.gaugeCaption}>{bid.label}</AppText></AppText> : null}
                  </>
                ) : undefined
              }
              onOpen={() => onOpen(route)}
              accessibilityLabel={`${d.title}. ${moveWord(d)} in ${leagueName}. ${d.summary}`}
              accessibilityHint="Opens this move"
              testID={`today-move-${d.key}`}
            />
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Your lineup
// ---------------------------------------------------------------------------------------------------------------------

const LINEUP_SHOWN = 5;

export function TodayLineupMeters({ rows, week, onSeeAll }: { rows: ReadonlyArray<LineupMeterRow>; week: number | null; onSeeAll: () => void }) {
  const { colors, styles } = useStyles();
  if (rows.length === 0) return null;
  const shown = rows.slice(0, LINEUP_SHOWN);
  return (
    <View style={styles.section} testID="today-lineup">
      <SectionHeading title="Your lineup" right={week != null ? <AppText style={styles.muted}>Week {week}</AppText> : undefined} />
      <GlassCard padding="none">
        {shown.map((r, i) => {
          const caption = projectionCaption(r);
          const fillColor = r.onPace === false ? colors.warning : colors.success;
          return (
            <View key={r.key} style={i > 0 && styles.divider} testID="today-lineup-row">
              {/* The whole row opens the player, not just his photo. */}
              <PlayerTap player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }}>
                <View style={styles.lineupRow}>
                  <PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier="row" />
                  <View style={styles.lineupText}>
                    <AppText style={styles.lineupName}>{shortPlayerName(r.name)}</AppText>
                    <AppText style={styles.muted} numberOfLines={1}>{[r.slot, r.team, r.injury, r.sub].filter(Boolean).join(' · ')}</AppText>
                  </View>
                  <View style={styles.lineupValue}>
                    {r.value != null ? <AppText style={[styles.lineupPoints, { color: r.valueKind === 'points' ? (r.onPace === false ? colors.textPrimary : colors.successBright) : colors.textPrimary }]}>{r.value}</AppText> : null}
                    {r.fill != null ? (
                      <View style={styles.meter} accessibilityRole="progressbar" accessibilityLabel={caption ?? 'projected'} accessibilityValue={{ min: 0, max: 100, now: Math.round(r.fill * 100) }}>
                        <View style={[styles.meterFill, { width: `${Math.round(r.fill * 100)}%`, backgroundColor: fillColor }]} />
                      </View>
                    ) : null}
                    {caption ? <AppText style={styles.muted}>{caption}</AppText> : null}
                  </View>
                </View>
              </PlayerTap>
            </View>
          );
        })}
        <View style={styles.divider}>
          <PressableScale onPress={onSeeAll} accessibilityRole="link" accessibilityLabel={`See all ${rows.length} starters`} style={styles.footerLink}>
            <AppText style={[styles.link, { color: colors.accent }]}>See all {rows.length} starters</AppText>
            <Icon name="chevron-right" size="sm" color={colors.accent} />
          </PressableScale>
        </View>
      </GlassCard>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// NFL scores
// ---------------------------------------------------------------------------------------------------------------------

export function TodayScores({ games, week, onOpen }: { games: DeskGameView[]; week: number | null; onOpen: (g: DeskGameView) => void }) {
  const { styles } = useStyles();
  if (games.length === 0) return null;
  return (
    <View style={styles.sectionFlush} testID="today-scores">
      <View style={styles.inset}>
        <SectionHeading title="NFL scores" right={week != null ? <AppText style={styles.muted}>Week {week}</AppText> : undefined} />
      </View>
      <GameRail games={games} onOpen={onOpen} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Team strength and long-term outlook
// ---------------------------------------------------------------------------------------------------------------------

export function TodayStrength({ rings, outlook, leagueSize }: { rings: ReadonlyArray<StrengthRing>; outlook: ReadonlyArray<OutlookRow>; leagueSize: number | null }) {
  const { colors, styles } = useStyles();
  if (rings.length === 0 && outlook.length === 0) return null;
  return (
    <View style={styles.section} testID="today-strength">
      <SectionHeading title="Your team strength" right={leagueSize ? <AppText style={styles.muted}>Rank in {leagueSize} teams</AppText> : undefined} />
      <GlassCard>
        {rings.length > 0 ? (
          <View style={styles.rings}>
            {rings.map((r) => (
              <View key={r.position} style={styles.ringCell} accessible accessibilityLabel={`${r.position}, ${r.caption}`}>
                <CircularProgressRing percent={r.fill} size={64} strokeWidth={6} color={r.fill >= 50 ? colors.success : colors.warning} valueLabel={`#${r.rank}`} valueFontScale={0.28} />
                <AppText style={styles.ringPos}>{r.position}</AppText>
                <AppText style={styles.muted}>{r.caption}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        {outlook.length > 0 ? (
          <View style={[styles.outlook, rings.length > 0 && styles.outlookRule]}>
            <AppText style={styles.outlookTitle} accessibilityRole="header">Long-term outlook</AppText>
            {outlook.map((o) => (
              <View key={o.key} style={styles.outlookRow} accessible accessibilityLabel={`${o.label}, ${ordinal(o.rank)} of ${o.of}`}>
                <AppText style={styles.outlookLabel}>{o.label}</AppText>
                <View style={styles.outlookBar}>
                  <PercentileBar percentile={o.fill} />
                </View>
                <AppText style={styles.outlookRank}>{ordinal(o.rank)}</AppText>
              </View>
            ))}
          </View>
        ) : null}
      </GlassCard>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Your other leagues
// ---------------------------------------------------------------------------------------------------------------------

export function TodayOtherLeagues({ rows, onOpen }: { rows: ReadonlyArray<OtherLeagueRow>; onOpen: (row: OtherLeagueRow) => void }) {
  const { colors, styles } = useStyles();
  if (rows.length === 0) return null;
  return (
    <View style={styles.section} testID="today-other-leagues">
      <SectionHeading title="Your other leagues" />
      <GlassCard padding="none">
        {rows.map((r, i) => {
          const line = [r.standing, r.mine != null ? `${r.mine} to ${r.theirs}` : r.trailing].filter(Boolean).join(' · ');
          return (
            <PressableScale key={r.id} onPress={() => onOpen(r)} accessibilityRole="button" accessibilityLabel={r.label} accessibilityHint="Opens this league" style={[styles.leagueRow, i > 0 && styles.divider]} testID="today-other-league">
              <View style={styles.lineupText}>
                <AppText style={styles.lineupName}>{r.name}</AppText>
                {line ? <AppText style={styles.muted}>{line}</AppText> : null}
              </View>
              {r.state ? <AppText style={[styles.state, { color: r.state === 'winning' ? colors.successBright : colors.warning }]}>{r.state === 'winning' ? 'Winning' : 'Behind'}</AppText> : null}
              <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
            </PressableScale>
          );
        })}
      </GlassCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: 0 },
    sectionFlush: { gap: 0 },
    inset: {},
    stack: { gap: spacing.md },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    link: { fontSize: FS.body, fontWeight: fontWeights.semibold },
    gauge: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    gaugeText: { gap: 1, flexShrink: 1 },
    gaugeName: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    gaugeProj: { fontSize: FS.body, fontWeight: fontWeights.bold, color: colors.textPrimary },
    gaugeCaption: { fontSize: FS.bodySm, color: colors.textSecondary },
    bid: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.successBright },
    tierRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    lineupRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 64 },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    lineupText: { flex: 1, minWidth: 0, gap: 2 },
    lineupName: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    lineupValue: { alignItems: 'flex-end', gap: 4, minWidth: 84 },
    lineupPoints: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, fontVariant: ['tabular-nums'] },
    meter: { width: 84, height: 4, borderRadius: radii.pill, backgroundColor: colors.surfaceSolid, overflow: 'hidden' },
    meterFill: { height: '100%', borderRadius: radii.pill },
    footerLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    rings: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
    ringCell: { flex: 1, alignItems: 'center', gap: spacing.xs },
    ringPos: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.textPrimary },
    outlook: { gap: spacing.sm },
    outlookRule: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    outlookTitle: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.textPrimary },
    outlookRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 32 },
    outlookLabel: { width: 112, fontSize: FS.body, color: colors.textPrimary },
    outlookBar: { flex: 1, marginTop: -6 },
    outlookRank: { width: 40, textAlign: 'right', fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.textPrimary },
    leagueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 64 },
    state: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold },
  });
}
