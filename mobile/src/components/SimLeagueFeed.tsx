import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import EmptyState from './EmptyState';
import GlassCard from './GlassCard';
import { MotionIn } from './Motion';
import { Icon } from './Icon';
import PressableScale from './PressableScale';
import { SimFace, SimFeedSheet } from './SimHomeParts';
import { SimTeamLogo } from './SimTeamIdentity';
import { SimPlayerChip, SimSeeAll, SimTeamLink, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import ToneBadge, { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import type { SimGamePlayer, SimHomeInjury, SimLeagueResponse, SimTransactionPlayer } from '../lib/simGame';
import { SIM_FEED_FILTERS, simFeedFilter, simFeedItems, simFeedOpenLabel, simFeedTarget, type SimFeedFilter, type SimFeedItem } from '../lib/simHomeView';
import { simPreview } from '../lib/simLayout';
import { FS, radii, spacing, type ThemeColors } from '../theme';

function asFace(p: SimTransactionPlayer) {
  return { id: p.id, headshot_id: p.headshot_id, name: p.name, pos: p.pos, team: p.team ?? null };
}

/** The week's biggest upset as a hero: both crests, the score, and how far down the standings the winner was. */
function UpsetHero({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const s = item.score;
  if (!s) return null;
  const w = names[s.winnerId] ?? 'Winner';
  const l = names[s.loserId] ?? 'Loser';
  return (
    <GlassCard testID="sim-feed-upset" style={{ borderColor: withAlpha(colors.premium, 0.45) }}>
      <View style={styles.between}>
        <AppText style={[styles.eyebrow, { color: colors.premium }]}>Upset of the week</AppText>
        {item.week != null ? <AppText style={styles.caption}>{`Week ${item.week}`}</AppText> : null}
      </View>
      <View style={styles.vs}>
        <View style={styles.col}>
          <SimTeamLink teamId={s.winnerId} name={w} size="hero" stacked />
          <AppText style={[styles.score, { color: colors.success }]}>{s.winnerPts.toFixed(1)}</AppText>
        </View>
        <ToneBadge label={`#${s.winnerRank} beat #${s.loserRank}`} color={colors.premium} />
        <View style={styles.col}>
          <SimTeamLink teamId={s.loserId} name={l} size="hero" stacked />
          <AppText style={[styles.score, { color: colors.textSecondary }]}>{s.loserPts.toFixed(1)}</AppText>
        </View>
      </View>
      <PressableScale onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={`${w} beat ${l}. Open the upset`} testID="sim-feed-upset-open" style={styles.openRow}>
        <AppText style={[styles.small, styles.grow, { textAlign: 'center' }]}>{`${w} (#${s.winnerRank} in the standings) beat ${l} (#${s.loserRank}).`}</AppText>
        <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
      </PressableScale>
    </GlassCard>
  );
}

function FeedCard({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const first = item.teamIds[0];
  const teamName = first ? (names[first] ?? item.lead) : item.lead;
  const title = item.kind === 'upset' ? item.text : item.kind === 'injury' || item.kind === 'streak' ? item.lead : teamName || item.label;
  return (
    <GlassCard testID="sim-feed-card">
      <PressableScale onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={simFeedOpenLabel(item)} testID="sim-feed-card-open" style={styles.openCard}>
        <View style={styles.head}>
          {item.kind === 'injury' && item.players[0] ? <SimFace player={asFace(item.players[0])} size={44} /> : first ? <SimTeamLogo name={teamName || 'Team'} size="card" /> : null}
          <View style={styles.grow}>
            <AppText style={styles.title}>{title}</AppText>
            {item.week != null ? <AppText style={styles.caption}>{`Week ${item.week}`}</AppText> : null}
          </View>
          <ToneBadge label={item.label} color={simToneColor(item.tone, colors)} />
          <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
        </View>
        {item.kind !== 'upset' ? <AppText style={styles.small}>{item.text}</AppText> : null}
      </PressableScale>
      {item.kind !== 'injury' && item.players.length > 0 ? (
        <View style={styles.wrap}>
          {item.players.map((p) => (
            <View key={`${p.role}-${p.id}`} style={styles.playerRow}>
              <ToneBadge label={p.role} color={simToneColor(p.role === 'get' || p.role === 'add' ? 'success' : 'muted', colors)} size="xs" />
              <SimPlayerChip player={p} size={32} />
            </View>
          ))}
        </View>
      ) : null}
      {item.run ? (
        <View style={styles.wrap}>
          {item.run.map((r, i) => <ToneBadge key={i} label={r} color={colors.success} />)}
        </View>
      ) : null}
    </GlassCard>
  );
}

/** The League tab's Feed: filters, the upset of the week, then every story as a card with faces and crests. Mirrors web SimLeagueFeed. */
export function SimLeagueFeed({ ctx, league, names }: { ctx: SimCtx; league: SimLeagueResponse; names: Record<string, string> }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [filter, setFilter] = useState<SimFeedFilter>('all');
  const [all, setAll] = useState(false);
  const [injuries, setInjuries] = useState<SimHomeInjury[]>([]);
  const { gameId } = ctx;
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(api.getSimHome(gameId))
      .then((body) => {
        if (!cancelled && body && !body.reason) setInjuries(body.injuries ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick]);
  const items = useMemo(() => simFeedItems({ league, names, youId: ctx.game.you?.team_id, injuries, week: ctx.game.week }), [league, names, ctx.game.you?.team_id, ctx.game.week, injuries]);
  const featured = items.find((i) => i.kind === 'upset');
  const shown = simFeedFilter(items, filter).filter((i) => !(filter === 'all' && i === featured));
  const page = simPreview(shown, all, 8);
  const [story, setStory] = useState<SimFeedItem | null>(null);
  const openStory = (item: SimFeedItem) => {
    const t = simFeedTarget(item);
    if (t.kind === 'player') ctx.openPlayer(t.player as unknown as SimGamePlayer);
    else if (t.kind === 'team') ctx.openTeam(t.teamId);
    else setStory(item);
  };
  const showHero = Boolean(featured) && (filter === 'all' || filter === 'upset');
  return (
    <View style={common.stack} testID="sim-league-feed">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityLabel="Feed filter">
        {SIM_FEED_FILTERS.map((f) => {
          const on = f.value === filter;
          return (
            <Pressable key={f.value} onPress={() => setFilter(f.value)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, { borderColor: on ? colors.accent : colors.border, backgroundColor: on ? withAlpha(colors.accent, 0.15) : 'transparent' }]}>
              <AppText style={[styles.bold, { color: on ? colors.accent : colors.textSecondary }]}>{f.label}</AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      {showHero && featured ? <UpsetHero item={featured} names={names} onOpen={openStory} /> : null}
      {items.length === 0 ? (
        <EmptyState icon="newspaper-outline" title="Quiet so far" subtitle="Trades, waiver moves, upsets and streaks show up here once the season gets going." />
      ) : shown.length === 0 && !showHero ? (
        <EmptyState icon="newspaper-outline" title="Nothing here yet" subtitle="No stories of this kind so far this season." />
      ) : (
        page.shown.map((item, i) => (
          <MotionIn key={item.id} index={i} count={page.shown.length}>
            <FeedCard item={item} names={names} onOpen={openStory} />
          </MotionIn>
        ))
      )}
      <SimSeeAll hidden={page.hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      {story ? <SimFeedSheet item={story} names={names} onOpenPlayer={ctx.openPlayer} onClose={() => setStory(null)} /> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    openRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    openCard: { gap: spacing.sm, minHeight: 44 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    playerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    small: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    bold: { fontSize: FS.label, fontWeight: '800', color: colors.textPrimary },
    title: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    score: { fontSize: FS.display, fontWeight: '800' },
    vs: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    col: { flex: 1, alignItems: 'center', gap: spacing.xs },
    filters: { gap: spacing.sm, paddingVertical: 2 },
    chip: { minHeight: 36, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1 },
  });
}
