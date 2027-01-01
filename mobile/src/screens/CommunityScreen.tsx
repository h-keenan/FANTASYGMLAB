import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../components/AppText';
import { SkeletonList, SkeletonPage } from '../components/Skeleton';
import EmptyState from '../components/EmptyState';
import GridBackground from '../components/GridBackground';
import InfoMark from '../components/InfoMark';
import SectionHeading from '../components/SectionHeading';
import SharedTradesFeed from '../components/SharedTradesFeed';
import { useSharedTradeReactions } from '../lib/useSharedTradeReactions';
import ValuesCredit from '../components/ValuesCredit';
import CommunityTradesFeed from '../components/CommunityTradesFeed';
import { api, type CommunityTradesResponse, type SharedCommunityTrade } from '../lib/api';
import {
  COMMUNITY_EMPTY_SUBTITLE,
  COMMUNITY_EMPTY_TITLE,
  COMMUNITY_FEED_INFO,
  COMMUNITY_FEED_TITLE,
  COMMUNITY_REACT_FAILED,
  reactionAction,
  reactionFailed,
  sharedReactionEmoji,
  reportFailed,
  toggleReactionInList,
} from '../lib/communityTrades';
import { useLastLeague } from '../lib/useLastLeague';
import { useOrbClearance } from '../lib/orbLayout';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import ErrorState from '../components/ErrorState';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * Community: the anonymized craziest trades this week (with emoji reactions, same GET /v1/community/trades as web)
 * above the trades other users chose to share. Web has this as its own
 * nav row; in the app the same feed (the same SharedTradesFeed, the same
 * GET /v1/community/shared-trades) lived only at the bottom of Trade History,
 * four taps deep (UX audit 2026-11-03). This screen is that feed on its own,
 * reachable from the orb. Trade History keeps its copy at the bottom.
 */
export default function CommunityScreen() {
  const navigation = useNavigation<Nav>();
  // Community is the third tab of Social now; an old link or row lands there.
  useEffect(() => {
    navigation.replace('Friends', { tab: 'community' });
  }, [navigation]);
  return null;
}

/** The Community feed, as the third tab of Social (screens/FriendsScreen.tsx). `header` is the Social title and tab row. */
export function CommunityBody({ header }: { header?: React.ReactNode }) {
  const navigation = useNavigation<Nav>();
  const lastLeague = useLastLeague();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shared, setShared] = useState<{ available: boolean; trades: SharedCommunityTrade[]; reactionEmoji: string[] } | null>(null);
  const [feed, setFeed] = useState<CommunityTradesResponse | null>(null);
  const [reactError, setReactError] = useState(false);
  const inFlight = useRef<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh: boolean) => {
    if (isRefresh) setRefreshing(true);
    setFailed(false);
    try {
      // The shared-trades section fails soft (a missing table never blanks the screen); the craziest feed is the page.
      const [r, crazy] = await Promise.all([
        api.getSharedCommunityTrades().catch(() => ({ available: false, trades: [] as SharedCommunityTrade[], reactions_available: false, reaction_emoji: [] as string[] })),
        api.getCommunityTrades(),
      ]);
      setShared({ available: Boolean(r.available), trades: r.trades, reactionEmoji: sharedReactionEmoji(r) });
      setFeed(crazy);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Optimistic, and self-inverse: a failed write toggles the same reaction back (same behavior as web).
  const handleReact = useCallback((outcomeId: string, emoji: string) => {
    const key = `${outcomeId}:${emoji}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setReactError(false);
    const item = feed?.trades.find((t) => t.id === outcomeId);
    if (!item) {
      inFlight.current.delete(key);
      return;
    }
    const action = reactionAction(item, emoji);
    setFeed((cur) => (cur ? { ...cur, trades: toggleReactionInList(cur.trades, outcomeId, emoji) } : cur));
    const revert = () => {
      setFeed((cur) => (cur ? { ...cur, trades: toggleReactionInList(cur.trades, outcomeId, emoji) } : cur));
      setReactError(true);
    };
    api
      .reactToCommunityTrade(outcomeId, emoji, action)
      .then((result) => {
        if (reactionFailed(result)) revert();
      })
      .catch(revert)
      .finally(() => inFlight.current.delete(key));
  }, [feed]);

  const setSharedTrades = useCallback((change: (list: SharedCommunityTrade[]) => SharedCommunityTrade[]) => {
    setShared((cur) => (cur ? { ...cur, trades: change(cur.trades) } : cur));
  }, []);
  const sharedReactions = useSharedTradeReactions(shared?.trades ?? [], setSharedTrades);

  if (!shared && !failed) {
    if (!header) return <SkeletonPage label="the Community feed" layout="list" topInset={headerHeight} />;
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance }]}>
          {header}
          <SkeletonList label="the Community feed" count={4} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        {header}
        {feed ? (
          <>
            <SectionHeading title={COMMUNITY_FEED_TITLE} info={<InfoMark label="craziest trades" lines={[COMMUNITY_FEED_INFO]} />} />
            {feed.trades.length > 0 ? (
              <CommunityTradesFeed trades={feed.trades} reactionEmoji={feed.reaction_emoji} onReact={handleReact} />
            ) : (
              <EmptyState
                icon="people-circle-outline"
                title={COMMUNITY_EMPTY_TITLE}
                subtitle={COMMUNITY_EMPTY_SUBTITLE}
                actionLabel={lastLeague ? 'Analyze a trade of your own' : undefined}
                onPressAction={
                  lastLeague
                    ? () => navigation.navigate('Trades', { leagueId: lastLeague.leagueId, leagueName: lastLeague.leagueName, initialTab: 'make' })
                    : undefined
                }
              />
            )}
            {reactError ? <AppText style={styles.error}>{COMMUNITY_REACT_FAILED}</AppText> : null}
          </>
        ) : null}
        {failed ? (
          <ErrorState compact title="Couldn't load the Community feed" onRetry={() => void load(false)} />
        ) : shared && shared.available ? (
          <>
            <SectionHeading
              title="Shared trades"
              info={
                <InfoMark
                  label="shared trades"
                  lines={['Trades other users chose to share from the Trade Analyzer. Names are never shown, only a display name they picked. You can share your own from a trade verdict, and delete it any time.']}
                />
              }
            />
            <SharedTradesFeed
              available={shared.available}
              trades={shared.trades}
              reactions={shared.reactionEmoji.length > 0 ? { emoji: shared.reactionEmoji, onReact: sharedReactions.onReact } : undefined}
              reactError={sharedReactions.error}
              onDelete={async (id) => {
                // Remove from the list only once the server confirms, so a failed delete shows an error on the card.
                try {
                  const result = await api.deleteSharedCommunityTrade(id);
                  if (!result?.ok) return false;
                } catch {
                  return false;
                }
                setShared((cur) => (cur ? { ...cur, trades: cur.trades.filter((t) => t.id !== id) } : cur));
                return true;
              }}
              onReport={async (id) => {
                try {
                  return !reportFailed(await api.reportSharedCommunityTrade(id));
                } catch {
                  return false;
                }
              }}
            />
          </>
        ) : null}
        <ValuesCredit />
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    container: { flex: 1, backgroundColor: 'transparent' },
    center: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md },
    // A reaction that did not save is not destructive and not an injury: plain text, not red.
    error: { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md },
  });
}
