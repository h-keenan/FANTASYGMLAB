import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { SCOREBOARD_ALT, SCOREBOARD_BLOCKS, SCOREBOARD_GAMES } from '../lib/scoreboardSample';
import { radii, spacing, FS } from '../theme';

/**
 * The first-screen visual (app twin of web-next's components/ui/ScoreboardHero.tsx): three strong colour blocks with our
 * own scoreboard of made-up teams in front. No player photos, NFL logos or team marks (rights undecided). ONE swappable
 * component: replace this file (and the web twin) to change the visual; callers only give it room to fill. Data lives in
 * lib/scoreboardSample.ts. Text sits only on the black panel (fixed white on black, green status) in both themes, so
 * contrast never depends on the block colours or the device theme.
 */
const PANEL = '#000000';
const INK = '#ffffff';
const INK_SOFT = '#aeaeb2';
const LIVE = '#30d158';
const RULE = '#38383a';

export default function ScoreboardHero() {
  return (
    <View style={styles.hero} accessible accessibilityRole="image" accessibilityLabel={SCOREBOARD_ALT} testID="scoreboard-hero">
      <View style={styles.blocks} importantForAccessibility="no-hide-descendants">
        {SCOREBOARD_BLOCKS.map((color) => (
          <View key={color} style={[styles.block, { backgroundColor: color }]} />
        ))}
      </View>
      <View style={styles.panel} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {SCOREBOARD_GAMES.map((game, i) => (
          <View key={game.key} style={[styles.game, i > 0 ? styles.gameRule : null]}>
            {[game.away, game.home].map((team) => (
              <View key={team.code} style={styles.team}>
                <AppText style={styles.code}>{team.code}</AppText>
                <AppText style={styles.score}>{game.live ? String(team.score) : ''}</AppText>
              </View>
            ))}
            <AppText style={[styles.status, game.live ? styles.statusLive : null]}>{game.status}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flex: 1, minHeight: 240, justifyContent: 'flex-end', backgroundColor: PANEL },
  blocks: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  block: { flex: 1 },
  panel: { flexDirection: 'row', gap: spacing.sm, margin: spacing.lg, padding: spacing.md, backgroundColor: PANEL, borderRadius: radii.lg },
  game: { flex: 1, minWidth: 0, gap: spacing.xs },
  gameRule: { paddingLeft: spacing.md, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: RULE },
  team: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.xs },
  code: { fontSize: FS.titleSm, fontWeight: '700', color: INK },
  score: { fontSize: FS.display, lineHeight: 36, fontWeight: '700', color: INK, fontVariant: ['tabular-nums'] },
  status: { fontSize: FS.caption, color: INK_SOFT },
  statusLive: { color: LIVE, fontWeight: '600' },
});
