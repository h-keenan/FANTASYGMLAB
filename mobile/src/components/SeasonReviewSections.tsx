import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AccentCard from './AccentCard';
import TrendChart from './TrendChart';
import AppText from './AppText';
import CompactModule from './CompactModule';
import GlassCard from './GlassCard';
import ListRow from './ListRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import { SimTeamLogo } from './SimTeamIdentity';
import { listRowDivider } from '../lib/uiPrimitives';
import PositionBadge from './PositionBadge';
import RecapCard from './RecapCard';
import { RECAP_CARD_ROWS, recapCardModel } from '../lib/recapCard';
import { SimPlayerChip as BaseChip, createSimStyles, simToneColor } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SimPlayerRef } from '../lib/simGame';
import type {
  ReviewCard,
  ReviewGameRow,
  ReviewGlyph,
  ReviewLeaderGroup,
  ReviewPathStep,
  ReviewPlayer,
  ReviewSection,
  ReviewStat,
  ReviewSwap,
  ReviewTallyGroup,
  ReviewTone,
} from '../lib/simReview';
import { reviewSectionParts } from '../lib/simReview';
import { fontWeights, radii, spacing, FS } from '../theme';
import { swipeLockProps } from './swipeLock';

/**
 * The data-driven Season in Review body (twin of web's SeasonReviewSections):
 * renders a typed `ReviewSection[]` so the sim's final grade page and the
 * future real-league yearly summary share one set of cards. Theme tokens only.
 */

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const REVIEW_ICON: Record<ReviewGlyph, IconName> = {
  lineup: 'clipboard-outline',
  waiver: 'add-circle-outline',
  trade: 'swap-horizontal',
  draft: 'ticket-outline',
  injury: 'medkit-outline',
  boom: 'trending-up',
  bust: 'trending-down',
  game: 'stopwatch-outline',
  trophy: 'trophy-outline',
  rank: 'analytics-outline',
  leader: 'bar-chart-outline',
  stats: 'stats-chart-outline',
  path: 'flag-outline',
};

const ROLE_BADGE: Record<string, { label: string; tone: ReviewTone }> = {
  get: { label: 'Got', tone: 'success' },
  give: { label: 'Sent', tone: 'warning' },
  add: { label: 'Added', tone: 'success' },
  drop: { label: 'Dropped', tone: 'warning' },
  pick: { label: 'Pick', tone: 'accent' },
  hurt: { label: 'Hurt', tone: 'danger' },
  bench: { label: 'Benched', tone: 'warning' },
  started: { label: 'Started', tone: 'muted' },
  boom: { label: 'Boom', tone: 'success' },
  bust: { label: 'Bust', tone: 'warning' },
};

function SimPlayerChip({ player, size, hidePosition }: { player: ReviewPlayer; size?: number; hidePosition?: boolean }) {
  return <BaseChip player={player as unknown as SimPlayerRef} size={size} hidePosition={hidePosition} />;
}

export function ReviewGlyphChip({ glyph, tone, size = 28 }: { glyph: ReviewGlyph; tone: ReviewTone; size?: number }) {
  const { colors } = useThemeMode();
  const color = simToneColor(tone, colors);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}26` }}
    >
      <Ionicons name={REVIEW_ICON[glyph]} size={Math.round(size * 0.58)} color={color} />
    </View>
  );
}

export function ReviewDeltaText({ text, tone, small = false }: { text: string; tone: ReviewTone; small?: boolean }) {
  const { colors } = useThemeMode();
  return <AppText style={{ fontSize: small ? FS.bodySm : FS.titleSm, fontWeight: '800', color: simToneColor(tone, colors) }}>{text}</AppText>;
}

/** One missed swap: who sat on top, who started under him, and what it cost (web SwapRow). */
function SwapRow({ swap }: { swap: ReviewSwap }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const line = (player: ReviewPlayer | null, label: string, pts: string, muted: boolean) => (
    <View style={styles.swapLine}>
      <AppText style={[common.muted, styles.swapLabel]}>{label}</AppText>
      <View style={common.grow}>{player ? <SimPlayerChip player={player} size={28} /> : <AppText style={common.small}>Empty spot</AppText>}</View>
      <AppText style={[common.bodyStrong, muted ? { color: colors.textSecondary } : null]}>{pts}</AppText>
    </View>
  );
  return (
    <View style={[styles.swap, { borderTopColor: colors.border }]} testID="review-swap">
      {line(swap.in, 'Sat', swap.inPts, false)}
      {line(swap.out, 'Started', swap.outPts, true)}
      <AppText style={[common.small, styles.swapGain, { color: simToneColor('warning', colors) }]}>{`${swap.gain} pts missed`}</AppText>
    </View>
  );
}

export function ReviewCardView({ card }: { card: ReviewCard }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const color = simToneColor(card.tone, colors);
  const swaps = card.swaps ?? [];
  const hidden = swaps.length ? 0 : card.players.length - 4;
  return (
    <AccentCard accent={color} compact>
      <View style={styles.cardHead}>
        <ReviewGlyphChip glyph={card.glyph} tone={card.tone} />
        <View style={common.grow}>
          <AppText style={[styles.kind, { color }]}>{card.label}</AppText>
          <AppText style={common.bodyStrong}>{card.headline}</AppText>
        </View>
        <View style={styles.end}>
          {card.delta && !swaps.length ? <ReviewDeltaText text={card.delta.text} tone={card.delta.tone} /> : null}
          {card.chip ? <ToneBadge label={card.chip.label} color={simToneColor(card.chip.tone, colors)} size="xs" /> : null}
        </View>
      </View>
      {swaps.map((s) => <SwapRow key={s.in.id} swap={s} />)}
      {card.swapsMore ? <AppText style={common.small}>{card.swapsMore}</AppText> : null}
      {(swaps.length ? [] : card.players.slice(0, 4)).map((p, i) => {
        const role = card.players.length > 1 && p.role ? ROLE_BADGE[p.role] : undefined;
        return (
          <View key={`${p.id}-${i}`} style={common.rowBetween}>
            <View style={common.grow}>
              <SimPlayerChip player={p} />
            </View>
            {role ? <ToneBadge label={role.label} color={simToneColor(role.tone, colors)} size="xs" /> : null}
          </View>
        );
      })}
      {hidden > 0 ? <AppText style={common.muted}>{`and ${hidden} more`}</AppText> : null}
      {card.detail ? <AppText style={common.small}>{card.detail}</AppText> : null}
    </AccentCard>
  );
}

const STEP_TONE: Record<ReviewPathStep['result'], ReviewTone> = { win: 'success', loss: 'warning', bye: 'warning' };

function PathView({ steps, caption }: { steps: ReviewPathStep[]; caption?: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={common.tight}>
      {caption ? <AppText style={common.muted}>{caption}</AppText> : null}
      {steps.map((s, i) => {
        const tone = STEP_TONE[s.result];
        const color = simToneColor(tone, colors);
        return (
          <View key={i} style={styles.step}>
            <View style={styles.rail}>
              <ReviewGlyphChip glyph={s.result === 'win' ? 'trophy' : s.result === 'bye' ? 'path' : 'bust'} tone={tone} />
              {i < steps.length - 1 ? <View style={[styles.railLine, { backgroundColor: colors.borderStrong }]} /> : null}
            </View>
            <View style={[common.rowBetween, styles.stepBody]}>
              <View style={common.grow}>
                <AppText style={common.bodyStrong}>{s.label}</AppText>
                {s.sub ? <AppText style={common.small}>{s.sub}</AppText> : null}
              </View>
              <View style={styles.end}>
                {s.score ? <AppText style={[common.bodyStrong, { color }]}>{s.score}</AppText> : null}
                <ToneBadge label={s.result === 'win' ? 'Won' : s.result === 'loss' ? 'Lost' : 'Bye'} color={color} size="xs" />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function JourneyView({ points, teams }: { points: { label: string; rank: number; sub?: string }[]; teams: number }) {
  const { colors } = useThemeMode();
  const best = Math.min(...points.map((p) => p.rank));
  const worst = Math.max(...points.map((p) => p.rank));
  const last = points[points.length - 1];
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <TrendChart
        points={points.map((p, i) => ({ x: i, y: p.rank, label: `${p.label} · ${p.sub ?? ''}`.replace(/ · $/, '') }))}
        name="Standings rank by week"
        unit="rank"
        xNoun="week"
        formatX={(i) => points[Math.round(i)]?.label ?? ''}
        formatY={(v) => `#${Math.round(v)}`}
        yDomain={[1, Math.max(2, teams)]}
        invertY
        height={120}
        pointColor={(pt, _ctx, c) => (pt.y === best ? c.success : pt.y === worst ? c.warning : undefined)}
        testID="review-journey-chart"
      />
      <View style={styles.journeyLabels}>
        <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{points[0].label}: #{points[0].rank}</AppText>
        <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>
          <AppText style={{ fontSize: FS.caption, color: colors.success }}>Peak #{best}</AppText> · <AppText style={{ fontSize: FS.caption, color: colors.warning }}>Low #{worst}</AppText>
        </AppText>
        <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{last.label}: #{last.rank}</AppText>
      </View>
    </View>
  );
}

function LeaderGroup({ group }: { group: ReviewLeaderGroup }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={common.row}>
        {group.pos ? <PositionBadge position={group.pos} /> : null}
        <AppText style={[styles.kind, { color: colors.textTertiary }]}>{group.pos ? 'Leaders' : group.title}</AppText>
      </View>
      {group.rows.map((r, i) => (
        <View key={`${r.player.id}-${i}`} style={[common.row, i ? common.divider : null, styles.leaderRow]}>
          <AppText style={[styles.rankNum, { color: i === 0 ? colors.accent : colors.textTertiary }]}>{i + 1}</AppText>
          <View style={common.grow}>
            <SimPlayerChip player={r.player} size={28} hidePosition={Boolean(group.pos)} />
          </View>
          <View style={styles.end}>
            <AppText style={[common.bodyStrong, r.highlight ? { color: colors.accent } : null]}>{r.value}</AppText>
            {r.sub ? <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }} numberOfLines={1}>{r.sub}</AppText> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function GameRow({ row }: { row: ReviewGameRow }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <AccentCard accent={row.tone === 'muted' ? colors.borderStrong : simToneColor(row.tone, colors)} compact>
      <View style={common.rowBetween}>
        <AppText style={[common.bodyStrong, common.grow]}>{row.label}</AppText>
        <AppText style={common.bodyStrong}>{row.score}</AppText>
      </View>
      <View style={common.rowBetween}>
        <AppText style={common.small}>{row.sub}</AppText>
        {row.chip ? <ToneBadge label={row.chip.label} color={simToneColor(row.chip.tone, colors)} size="xs" /> : null}
      </View>
    </AccentCard>
  );
}

/** The season's weekly awards added up (mirrors web TallyGroup): per award, its top holders as one list. */
function TallyGroup({ group }: { group: ReviewTallyGroup }) {
  const { colors } = useThemeMode();
  return (
    <View style={{ gap: spacing.xs }} testID="review-tally-group">
      <AppText style={{ fontSize: FS.caption, fontWeight: fontWeights.bold, color: colors.textTertiary }}>{group.title}</AppText>
      <GlassCard padding="none">
        {group.rows.map((r, i) => (
          <PlayerTap key={`${r.id}-${i}`} player={r.player ? { id: r.player.id, headshotId: r.player.headshot_id, name: r.player.name, position: r.player.pos, team: r.player.team } : { id: null, name: r.name }}>
          <ListRow
            avatar={r.player
              ? <PlayerAvatarSlot player={{ id: r.player.id, headshotId: r.player.headshot_id, name: r.player.name, position: r.player.pos, team: r.player.team }} tier="row" />
              : <SimTeamLogo name={r.name} seat={r.team_id} size="row" />}
            title={r.isYou ? `${r.name} (you)` : r.name}
            subtitle={r.sub}
            value={String(r.count)}
            valueLabel={r.count === 1 ? 'time' : 'times'}
            divider={listRowDivider(i, group.rows.length)}
          />
          </PlayerTap>
        ))}
      </GlassCard>
    </View>
  );
}

/** Swipeable snap cards (about 84% of the content width) instead of a tall stack. */
function Carousel({ children, label }: { children: React.ReactNode[]; label: string }) {
  const { width } = useWindowDimensions();
  // Screen gutters plus the section card's padding come off before taking 84%.
  const itemWidth = Math.max(220, Math.round((width - 64) * 0.84));
  const gap = spacing.sm;
  return (
    <ScrollView
      horizontal
      {...swipeLockProps}
      showsHorizontalScrollIndicator={false}
      snapToInterval={itemWidth + gap}
      decelerationRate="fast"
      // The scroll box clips at its edges: room inside for the cards' shadows, and a short card stays short.
      style={{ marginHorizontal: -gap, marginVertical: -gap }}
      contentContainerStyle={{ gap, padding: gap, alignItems: 'flex-start' }}
      accessibilityLabel={label}
    >
      {React.Children.map(children, (child) => (
        <View style={{ width: itemWidth }}>{child}</View>
      ))}
    </ScrollView>
  );
}

/** The stats as recap cards (the section heading above already names them, so a card has no kicker of its own): three label/value rows per card (mirrors web ReviewStatCards), every stat kept, a player chip under its row. */
function ReviewStatCards({ section }: { section: Extract<ReviewSection, { kind: 'stats' }> }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const groups: ReviewStat[][] = [];
  for (let i = 0; i < section.items.length; i += RECAP_CARD_ROWS) groups.push(section.items.slice(i, i + RECAP_CARD_ROWS));
  return (
    <View style={common.stack} testID="review-stat-cards">
      {groups.map((group, g) => {
        const rows = group.map((s, i) => ({ key: `${g}-${i}`, label: s.label, value: s.value, sub: s.sub ?? null, tone: s.tone }));
        const extras = Object.fromEntries(group.map((s, i) => [`${g}-${i}`, s.player ? <SimPlayerChip key={i} player={s.player} size={28} /> : null]));
        return <RecapCard key={g} model={recapCardModel({ kicker: '', rows })} extras={extras} testID="review-stat" />;
      })}
    </View>
  );
}

function SectionBody({ section }: { section: ReviewSection }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  switch (section.kind) {
    case 'stats':
      return <ReviewStatCards section={section} />;
    case 'cards':
      return <Carousel label={section.title}>{section.cards.map((c) => <ReviewCardView key={c.id} card={c} />)}</Carousel>;
    case 'path':
      return <PathView steps={section.steps} caption={section.caption} />;
    case 'journey':
      return <JourneyView points={section.points} teams={section.teams} />;
    case 'leaders':
      return <Carousel label={section.title}>{section.groups.map((g, i) => <LeaderGroup key={`${g.title}-${i}`} group={g} />)}</Carousel>;
    case 'tally':
      return <View style={common.stack} testID="review-tally">{section.groups.map((g) => <TallyGroup key={g.key} group={g} />)}</View>;
    case 'games':
      return <View style={common.stack}>{section.rows.map((r, i) => <GameRow key={i} row={r} />)}</View>;
  }
}

export function SeasonReviewSections({
  sections,
  only,
  closed = [],
}: {
  sections: readonly ReviewSection[];
  /** Render just these section ids (a Season in Review tab). */
  only?: readonly string[];
  /** Section ids that start collapsed. */
  closed?: readonly string[];
}) {
  const { colors } = useThemeMode();
  const list = only ? sections.filter((s) => only.includes(s.id)) : sections;
  return (
    <>
      {list.map((section) => (
        <CompactModule
          key={section.id}
          id={`review.${section.id}`}
          testID={`review-section-${section.id}`}
          defaultOpen={!closed.includes(section.id)}
          label={section.title}
          parts={reviewSectionParts(section)}
          title={section.title}
          iconNode={<Ionicons name={REVIEW_ICON[section.glyph]} size={18} color={colors.accent} />}
        >
          {section.note ? <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{section.note}</AppText> : null}
          <SectionBody section={section} />
        </CompactModule>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  kind: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1 },
  end: { alignItems: 'flex-end', gap: 4 },
  swap: { borderTopWidth: 1, paddingVertical: spacing.sm, gap: spacing.xs },
  swapLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  swapLabel: { minWidth: 52 },
  swapGain: { textAlign: 'right', fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  half: { width: '48%', flexGrow: 1 },
  tile: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: 2 },
  tileValue: { fontSize: FS.title, fontWeight: '800' },
  step: { flexDirection: 'row', gap: spacing.sm },
  rail: { width: 28, alignItems: 'center' },
  railLine: { width: 2, flex: 1, minHeight: 12 },
  stepBody: { flex: 1, paddingBottom: spacing.md, alignItems: 'flex-start' },
  journeyLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  leaderRow: { paddingVertical: spacing.xs },
  rankNum: { width: 16, fontSize: FS.caption, fontWeight: '800' },
});
