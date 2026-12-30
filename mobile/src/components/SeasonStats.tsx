import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import ErrorState from './ErrorState';
import GlassCard from './GlassCard';
import ListRow from './ListRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import { Sheet } from './Sheet';
import { SkeletonModule, SkeletonRegion } from './Skeleton';
import { useThemeMode } from '../context/ThemeModeContext';
import { listRowDivider } from '../lib/uiPrimitives';
import { normalizeWrappedDeck, wrappedSeasonStats, wrappedShortName, type SeasonStatsView } from '../lib/wrapped';
import { fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';

function Tile({ label, value, colors }: { label: string; value: string; colors: ThemeColors }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4, padding: spacing.md, borderRadius: radii.tile, backgroundColor: colors.glassInset }}>
      <AppText style={{ color: colors.textTertiary, fontSize: FS.caption }}>{label}</AppText>
      <AppText style={{ color: colors.textPrimary, fontSize: FS.titleSm, fontWeight: fontWeights.bold }}>{value}</AppText>
    </View>
  );
}

/**
 * The cards of the year-long Season stats screen (mirrors web-next/src/components/SeasonStats.tsx). Pure: it draws a `SeasonStatsView`
 * from lib/wrapped.ts `wrappedSeasonStats`, built from the same server deck the Season Wrapped story reads.
 */
export function SeasonStatsCards({ view }: { view: SeasonStatsView }) {
  const { colors } = useThemeMode();
  const [allWeeks, setAllWeeks] = useState(false);
  const { bench, luck } = view;
  if (!bench && !luck) {
    return <AppText testID="season-stats-empty" style={{ color: colors.textTertiary, fontSize: FS.bodySm }}>Nothing to show yet. Play a few more weeks.</AppText>;
  }
  return (
    <View style={styles.stack} testID="season-stats-cards">
      {bench ? (
        <CompactModule id="season-stats.bench" persist={false} title="Coulda-woulda lineup" parts={[{ key: 'sub', text: bench.sub }]} value={bench.chip} valueTone="success" icon="bench" testID="season-stats-bench">
          <View style={styles.stack}>
            <AppText style={{ color: colors.textPrimary, fontSize: FS.bodySm }}>{bench.summary}</AppText>
            {bench.yourPoints && bench.bestPossible ? (
              <View style={styles.tiles}>
                <Tile label="Your points" value={bench.yourPoints} colors={colors} />
                <Tile label="Best possible" value={bench.bestPossible} colors={colors} />
              </View>
            ) : null}
            {bench.misses.length ? (
              <GlassCard padding="none">
                {bench.misses.map((m, i) => (
                  <PlayerTap key={`${m.player.id}-${i}`} player={{ id: m.player.id, headshotId: m.player.headshot_id, name: m.player.name, position: m.player.pos, team: m.player.team }}>
                  <ListRow
                    avatar={<PlayerAvatarSlot player={{ id: m.player.id, headshotId: m.player.headshot_id, name: m.player.name, position: m.player.pos, team: m.player.team }} tier="row" />}
                    title={wrappedShortName(m.player.name)}
                    subtitle={m.line}
                    value={m.gain}
                    valueTone="money"
                    divider={listRowDivider(i, bench.misses.length)}
                  />
                  </PlayerTap>
                ))}
              </GlassCard>
            ) : null}
            {bench.weeks.length ? (
              <>
                <Button label={allWeeks ? 'Hide weeks' : 'See every week'} variant="ghost" onPress={() => setAllWeeks((v) => !v)} />
                {allWeeks ? (
                  <GlassCard padding="none" testID="season-stats-weeks">
                    {bench.weeks.map((w, i) => (
                      <ListRow key={w.week} title={w.label} subtitle={`Scored ${w.pts}, best ${w.best}`} value={`+${w.left}`} valueTone="money" divider={listRowDivider(i, bench.weeks.length)} />
                    ))}
                  </GlassCard>
                ) : null}
              </>
            ) : null}
          </View>
        </CompactModule>
      ) : null}
      {luck ? (
        <CompactModule id="season-stats.luck" persist={false} title="Luck index" parts={[{ key: 'sub', text: luck.sub }]} value={luck.chip} valueTone={luck.chipTone === 'good' ? 'success' : 'muted'} icon="insights" testID="season-stats-luck">
          <View style={styles.tiles}>
            <Tile label="Actual wins" value={luck.actual} colors={colors} />
            <Tile label="Expected wins" value={luck.expected} colors={colors} />
          </View>
        </CompactModule>
      ) : null}
    </View>
  );
}

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

/** Entry point: a quiet button next to "Your season, wrapped" that opens the Season stats sheet. Loads only when pressed. */
export function SeasonStatsLauncher({ load, label = 'Season stats' }: { load: () => Promise<unknown>; label?: string }) {
  const { colors } = useThemeMode();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [view, setView] = useState<SeasonStatsView | null>(null);
  const start = useCallback(async () => {
    setOpen(true);
    setStatus('loading');
    try {
      const deck = normalizeWrappedDeck(await load());
      const next = deck ? wrappedSeasonStats(deck) : null;
      setView(next);
      setStatus(next && (next.bench || next.luck) ? 'ready' : 'empty');
    } catch {
      setStatus('error');
    }
  }, [load]);
  const body = useMemo(() => {
    if (status === 'loading') return <SkeletonRegion label="Season stats" style={styles.stack}><SkeletonModule lines={1} /><SkeletonModule lines={1} /></SkeletonRegion>;
    if (status === 'error') return <ErrorState title="Season stats did not load" message="Check your connection and try again." onRetry={start} compact />;
    if (status === 'ready' && view) return <SeasonStatsCards view={view} />;
    if (status === 'empty') return <AppText testID="season-stats-empty" style={{ color: colors.textTertiary, fontSize: FS.bodySm }}>Nothing to show yet. Play a few more weeks.</AppText>;
    return null;
  }, [status, view, colors, start]);
  return (
    <>
      <Button label={label} variant="ghost" onPress={start} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Season stats" description={view ? [view.team, view.sub].filter(Boolean).join(', ') : undefined}>
        {body}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  tiles: { flexDirection: 'row', gap: spacing.sm },
});
