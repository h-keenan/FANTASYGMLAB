import { swipeLockProps } from './swipeLock';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import PlayerAvatar from './PlayerAvatar';
import NewsFeed from './NewsFeed';
import PlayerName from './PlayerName';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  buildNewsDigest,
  newsHeadlineChip,
  type DigestItem,
  type NewsFilterKey,
  type NewsStripPlayer,
} from '../lib/newsDigest';
import { buildNewsFeed, type NewsFeedItem } from '../lib/newsFeedView';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * The roster-first News digest, native twin of web-next/src/components/NewsDigest.tsx (logic: lib/newsDigest.ts and
 * lib/newsFeedView.ts, byte-identical twins). A PFP strip that filters to one player, then one feed (components/NewsFeed.tsx):
 * a hero story for a player on your roster, your players' stories first, the league-wide stories after, grouped by day.
 */

function RosterStrip({ players, active, onPick }: { players: NewsStripPlayer[]; active: string | null; onPick: (key: string | null) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <CompactModule id="news.roster" title={`Your roster · ${players.length} with news`} label="Your roster" parts={[{ key: 'count', text: `${players.length} with news`, tone: 'muted' }]} defaultOpen={active != null} testID="news-strip">
      <ScrollView horizontal {...swipeLockProps} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stripRow}>
        {players.map((p) => {
          const on = p.key === active;
          return (
            <Pressable
              key={p.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${p.name}, ${p.count} ${p.count === 1 ? 'item' : 'items'}`}
              onPress={() => onPick(on ? null : p.key)}
              style={styles.chip}
            >
              <View style={[styles.avatarWrap, on && { borderColor: colors.accent }]}>
                <PlayerAvatar playerId={p.id} tier={p.tier} size={44} fallbackLabel={p.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2)} />
                {p.unread ? <View style={[styles.dot, { backgroundColor: colors.accent, borderColor: colors.background }]} /> : null}
              </View>
              <PlayerName name={p.name} style={[styles.chipName, on && { color: colors.accent }]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </CompactModule>
  );
}

export default function NewsDigest({
  alerts,
  general,
  reasonNote,
  filter,
}: {
  alerts: readonly DigestItem[];
  general: readonly DigestItem[];
  /** Why there is no roster news (no league linked, empty roster), shown instead of an empty list. */
  reasonNote?: string | null;
  /** The News type filter, picked in the page's one control row. */
  filter: NewsFilterKey;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [playerKey, setPlayerKey] = useState<string | null>(null);
  const digest = useMemo(() => buildNewsDigest({ alerts, general, filter, playerKey }), [alerts, general, filter, playerKey]);
  const view = useMemo(
    () => buildNewsFeed({ roster: digest.rows.map((row) => ({ item: row.item as NewsFeedItem, impact: row.impact })), league: digest.league as NewsFeedItem[] }),
    [digest],
  );
  const chip = newsHeadlineChip(digest);
  const hasRoster = alerts.length > 0;
  return (
    <View style={styles.stack} testID="news-digest">
      {digest.strip.length > 0 ? <RosterStrip players={digest.strip} active={playerKey} onPick={setPlayerKey} /> : null}
      {chip ? <AppText style={styles.muted} testID="news-headline-chip">{chip}</AppText> : null}
      {digest.rows.length === 0 ? (
        <AppText style={styles.muted} testID="news-roster-empty">
          {reasonNote ?? (hasRoster ? 'No news on your players for this filter.' : 'No news on your players right now.')}
        </AppText>
      ) : null}
      <NewsFeed view={view} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    muted: { fontSize: FS.label, lineHeight: 19, color: colors.textTertiary },
    stripRow: { gap: spacing.sm, paddingBottom: spacing.xs },
    chip: { width: 68, alignItems: 'center', gap: 4, minHeight: 44 },
    avatarWrap: { borderRadius: 30, borderWidth: 2, borderColor: 'transparent', padding: 1 },
    dot: { position: 'absolute', top: -1, right: -1, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
    chipName: { fontSize: FS.caption, fontWeight: fontWeights.bold, color: colors.textSecondary, textAlign: 'center' },
  });
}
