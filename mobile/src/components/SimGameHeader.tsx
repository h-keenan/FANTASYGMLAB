import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Icon from './Icon';

import AppText from './AppText';
import PlaceButton from './PlaceButton';
import PlaceSwitcherSheet from './PlaceSwitcherSheet';
import { SimTeamLogo } from './SimTeamIdentity';
import SimGlyph from './SimGlyph';
import { useThemeMode } from '../context/ThemeModeContext';
import { simCompactSeason, simCompactWeek, simStatusChips } from '../lib/bottomNav';
import { simFmtRecord, type SimGame } from '../lib/simGame';
import type { SimTab } from '../lib/simGameFlow';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The phone game header: one line replacing the stacked "All games / Week /
 * Season / team" block. Back arrow to All games, the team as
 * a tappable chip (opens the team sheet), search (the GM sheet's search) and
 * the overflow menu (More: rules, reset week, delete). Mirrors web-next's
 * SimGameHeader; the text comes from the shared lib/bottomNav twin.
 */
export function SimGameHeader({ game, onHub, onTeam, onMore, onSearch, bell }: { game: SimGame; onHub: () => void; onTeam: (teamId: string) => void; onMore: () => void; /** Search finds players of THIS game (the Players tab and its search box), not the real NFL. */ onSearch: () => void; bell?: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const narrow = useWindowDimensions().width < 360;
  const you = game.you;
  const season = simCompactSeason(game.dynasty);
  const drafting = game.phase === 'draft';
  const showTeam = Boolean(you) && !drafting;
  // The same product tile and menu as every other header: the controller says "Fantasy Sim", one tap opens the switcher.
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const place = { kind: 'solo', gameId: game.id } as const;
  return (
    <View style={styles.wrap} testID="sim-game-header">
      <View style={styles.bar}>
        <Pressable onPress={onHub} accessibilityRole="button" accessibilityLabel="Back to all games" style={styles.icon}>
          <Icon name="chevron-left" size="lg" color={colors.textSecondary} />
        </Pressable>
        <PlaceButton compact place={place} onOpen={() => setSwitcherOpen(true)} />
        {showTeam && you ? (
          <Pressable
            onPress={() => you.team_id && onTeam(you.team_id)}
            accessibilityRole="button"
            accessibilityLabel={`Your team: ${you.name}, ${simFmtRecord(you)}. Open team`}
            style={[styles.chip, narrow && styles.chipNarrow]}
            testID="sim-team-chip"
          >
            {/* Under 360pt the crest steps aside so the name gets the room: two lines at most (web: the same). */}
            {narrow ? null : <SimTeamLogo name={you.name} seat={you.team_id} size='chip' />}
            <View style={styles.chipText}>
              <AppText style={styles.chipName} numberOfLines={narrow ? 2 : undefined}>{you.name}</AppText>
              {/* Week, season and record ride in the chip's second line (they used to be a ribbon row of their own). */}
              <AppText style={styles.chipSub} testID="game-heading">
                <AppText style={[styles.chipSub, { color: colors.accent }]}>{simCompactWeek(game)}</AppText>
                {season ? <AppText style={styles.chipSub} testID="dynasty-progress">{`  ${season}`}</AppText> : null}
                {`  ${simFmtRecord(you)}`}
              </AppText>
            </View>
          </Pressable>
        ) : drafting ? (
          // The draft room's immersive minimal chrome: back + title on ONE line, no ribbon row under it.
          <AppText style={[styles.week, { color: colors.accent }]} testID="game-heading">{simCompactWeek(game)}</AppText>
        ) : (
          <View style={styles.spacer} />
        )}
        {bell}
        {/* Under 360pt the team name needs this room; the menu and the Players tab open the same search (web: the same). */}
        {narrow && showTeam ? null : (
          <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel="Search players in this game" style={styles.icon}>
            <Icon name="search" size="md" color={colors.textSecondary} />
          </Pressable>
        )}
        <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel="Game menu: rules, reset week, delete" style={styles.icon}>
          <Icon name="more" size="md" color={colors.textSecondary} />
        </Pressable>
      </View>
      {switcherOpen ? <PlaceSwitcherSheet open={switcherOpen} onClose={() => setSwitcherOpen(false)} place={place} onSearch={onSearch} /> : null}
    </View>
  );
}

/** The pre-advance notes as small tappable chips under the header. Each jumps to the tab that fixes it. */
export function SimStatusChips({ game, onTab }: { game: SimGame; onTab: (tab: SimTab) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const chips = simStatusChips(game.pending, game);
  if (chips.length === 0) return null;
  return (
    <View style={styles.chips} accessibilityLabel="Before you advance" testID="sim-status-chips">
      {chips.map((chip) => {
        const color = chip.tone === 'warning' ? colors.warning : colors.accent;
        return (
          <Pressable
            key={chip.key}
            onPress={() => onTab(chip.tab)}
            accessibilityRole="button"
            accessibilityLabel={`${chip.label}. Open ${chip.tab === 'team' ? 'Team' : 'Trades'}`}
            style={[styles.statusChip, { borderColor: color, backgroundColor: colors.glassInset }]}
          >
            <SimGlyph name={chip.tone === 'warning' ? 'alert' : 'trade'} color={color} size={14} />
            <AppText style={[styles.statusLabel, { color }]}>{chip.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.xs },
    bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 52, paddingVertical: spacing.xs },
    icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    week: { flexGrow: 1, flexShrink: 1, fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    season: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    spacer: { flex: 1 },
    chip: {
      // One row with the controls: the team name wraps, never truncates (coridian_: no ellipsis on names).
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.glassInset,
    },
    // Two lines of name need square corners: a capsule cuts into the words.
    chipNarrow: { borderRadius: radii.md },
    chipText: { flex: 1, minWidth: 0 },
    chipSub: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    chipName: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    statusChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1 },
    statusLabel: { fontSize: FS.caption, fontWeight: '700' },
  });
}
