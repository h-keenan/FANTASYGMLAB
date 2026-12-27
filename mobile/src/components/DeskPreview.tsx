import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import {
  DESK_PREVIEW_ALT,
  DESK_PREVIEW_GAME,
  DESK_PREVIEW_LEAGUES,
  DESK_PREVIEW_PLAYERS,
  DESK_PREVIEW_PLAYERS_TITLE,
  DESK_PREVIEW_SUMMARY,
  DESK_PREVIEW_TITLE,
} from '../lib/deskPreviewSample';
import { radii, spacing, FS } from '../theme';

/**
 * The first-screen visual (app twin of web-next's components/ui/DeskPreview.tsx): a preview of The Desk drawn from made-up data
 * (lib/deskPreviewSample.ts). No player photos, NFL logos or team marks: a player is initials in a plain circle. ONE swappable
 * component: replace this file (and the web twin) to change the visual. The panel is a fixed dark surface with fixed text colours
 * in both themes, so contrast never depends on the device theme.
 */
const PANEL = '#000000';
const CARD = '#1c1c1e';
const INK = '#ffffff';
const INK_SOFT = '#aeaeb2';
const POSITIVE = '#30d158';
const RULE = '#38383a';
const CHIP = '#2c2c2e';

export default function DeskPreview() {
  return (
    <View style={styles.hero} accessible accessibilityRole="image" accessibilityLabel={DESK_PREVIEW_ALT} testID="desk-preview">
      <View style={styles.panel} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText style={styles.title}>{DESK_PREVIEW_TITLE}</AppText>
        <AppText style={styles.sub}>{DESK_PREVIEW_SUMMARY}</AppText>
        <View style={styles.list}>
          {DESK_PREVIEW_LEAGUES.map((l, i) => (
            <View key={l.key} style={[styles.row, i > 0 && styles.rule]}>
              <View style={styles.main}>
                <AppText style={styles.name}>{l.name}</AppText>
                <AppText style={[styles.sub, l.winning && { color: POSITIVE }]}>{l.status}</AppText>
              </View>
              {l.mine !== null && l.theirs !== null ? (
                <View style={styles.scores}>
                  <AppText style={styles.score}>{l.mine}</AppText>
                  <AppText style={[styles.score, { color: INK_SOFT }]}>{l.theirs}</AppText>
                </View>
              ) : null}
            </View>
          ))}
        </View>
        <AppText style={styles.heading}>{DESK_PREVIEW_PLAYERS_TITLE}</AppText>
        <View style={styles.list}>
          {DESK_PREVIEW_PLAYERS.map((p, i) => (
            <View key={p.initials} style={[styles.row, i > 0 && styles.rule]}>
              <View style={styles.initials}>
                <AppText style={styles.initialsText}>{p.initials}</AppText>
              </View>
              <View style={styles.main}>
                <AppText style={styles.name}>{p.name}</AppText>
              </View>
              <AppText style={[styles.score, { color: POSITIVE }]}>{p.points}</AppText>
            </View>
          ))}
        </View>
        <View style={styles.list}>
          <View style={styles.row}>
            <View style={styles.main}>
              <AppText style={styles.name}>{`${DESK_PREVIEW_GAME.away} ${DESK_PREVIEW_GAME.awayScore}, ${DESK_PREVIEW_GAME.home} ${DESK_PREVIEW_GAME.homeScore}`}</AppText>
              <AppText style={styles.sub}>{DESK_PREVIEW_GAME.clock}</AppText>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flex: 1, minHeight: 240, justifyContent: 'center', backgroundColor: PANEL },
  panel: { margin: spacing.lg, gap: spacing.sm },
  title: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: INK },
  heading: { marginTop: spacing.md, fontSize: FS.title, fontWeight: '700', color: INK },
  sub: { fontSize: FS.body, color: INK_SOFT },
  list: { backgroundColor: CARD, borderRadius: radii.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: RULE },
  main: { flex: 1, minWidth: 0 },
  name: { fontSize: FS.bodyLg, fontWeight: '600', color: INK },
  scores: { flexDirection: 'row', gap: spacing.md, alignItems: 'baseline' },
  score: { fontSize: FS.title, fontWeight: '700', color: INK, fontVariant: ['tabular-nums'] },
  initials: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: CHIP },
  initialsText: { fontSize: FS.body, fontWeight: '600', color: INK },
});
