import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';
import EmptyState from './EmptyState';
import GlassCard from './GlassCard';
import Chip from './Chip';
import ListRow from './ListRow';
import { SimFeedList, SimFeedSheet } from './SimHomeParts';
import { SimSeeAll, SimTeamLink, createSimStyles, type SimCtx } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simFetchOnce } from '../lib/simFetchOnce';
import type { SimGamePlayer, SimHomeInjury, SimLeagueResponse } from '../lib/simGame';
import { SIM_FEED_FILTERS, simFeedFilter, simFeedItems, simFeedTarget, type SimFeedFilter, type SimFeedItem } from '../lib/simHomeView';
import { simPreview } from '../lib/simLayout';
import { FS, spacing, type ThemeColors } from '../theme';

/** The week's biggest upset as a hero: both crests, the score, and how far down the standings the winner was. */
function UpsetHero({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const s = item.score;
  if (!s) return null;
  const w = names[s.winnerId] ?? 'Winner';
  const l = names[s.loserId] ?? 'Loser';
  return (
    <GlassCard open testID="sim-feed-upset">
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
      <ListRow
        title={`${w} (#${s.winnerRank} in the standings) beat ${l} (#${s.loserRank}).`}
        onPress={() => onOpen(item)}
        accessibilityLabel={`${w} beat ${l}. Open the upset`}
        divider={false}
        testID="sim-feed-upset-open"
      />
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
    simFetchOnce(`home:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimHome(gameId)))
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
        {SIM_FEED_FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={f.value === filter} onPress={() => setFilter(f.value)} />
        ))}
      </ScrollView>
      {showHero && featured ? <UpsetHero item={featured} names={names} onOpen={openStory} /> : null}
      {items.length === 0 ? (
        <EmptyState icon="newspaper-outline" title="Quiet so far" subtitle="Trades, waiver moves, upsets and streaks show up here once the season gets going." />
      ) : shown.length === 0 && !showHero ? (
        <EmptyState icon="newspaper-outline" title="Nothing here yet" subtitle="No stories of this kind so far this season." />
      ) : (
        <GlassCard open padding="none">
          <SimFeedList items={page.shown} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} showWeek />
        </GlassCard>
      )}
      <SimSeeAll hidden={page.hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      <HoldWhileClosing>{story ? <SimFeedSheet item={story} names={names} onOpenPlayer={ctx.openPlayer} onClose={() => setStory(null)} /> : null}</HoldWhileClosing>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.1 },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    small: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    score: { fontSize: FS.display, fontWeight: '800' },
    vs: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    col: { flex: 1, alignItems: 'center', gap: spacing.xs },
    filters: { gap: spacing.sm, paddingVertical: 2 },
  });
}
