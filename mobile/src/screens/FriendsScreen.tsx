import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import AppText from '../components/AppText';
import Button from '../components/Button';
import SegmentedTabBar from '../components/SegmentedTabBar';
import { FriendsFrame } from '../components/friends/FriendsFrame';
import { FriendsTab } from '../components/friends/FriendsView';
import { SocialChats } from '../components/friends/SocialChats';
import { useFriendsCount, useFriendsStore } from '../components/friends/useFriends';
import { useThemeMode } from '../context/ThemeModeContext';
import { FRIENDS_SHARE_LABEL } from '../lib/simFriends';
import { NO_SOCIAL_COUNTS, SOCIAL_SHARE_LINK, SOCIAL_TITLE, socialTabFrom, socialTabs, socialTabText, type SocialTab } from '../lib/simSocial';
import { useBottomPillContext } from '../lib/useBottomPillContext';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { CommunityBody } from './CommunityScreen';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * Social: one home for people (route Friends; the Community route opens its Community tab). Tabs: Friends, Chats, Community, with friends
 * switched off the page is Community alone. On phones the tabs live in the bottom bar (useBottomPillContext); the in-page row only shows when
 * the bar is not there. Tabs carry counts (Friends = requests plus league invites, Chats = unread). Web twin: web-next/src/components/friends/SocialPage.tsx.
 */
export default function FriendsScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Friends'>) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const counts = useFriendsCount();
  const { store, snap } = useFriendsStore();
  const [linkOpen, setLinkOpen] = useState(false);
  const [picked, setPicked] = useState<SocialTab | null>(null);
  const live = snap.phase !== 'off' && counts.status !== 'off';
  const tab = socialTabFrom(picked ?? route.params?.tab ?? null, live);
  const models = socialTabs(live, { ...NO_SOCIAL_COUNTS, count: snap.data?.badge ?? counts.count, chat_unread: counts.chatUnread });
  const go = (key: string) => {
    setPicked(key as SocialTab);
    navigation.setParams({ tab: key as SocialTab });
  };
  const pillOwnsTabs = useBottomPillContext(
    live ? { id: 'social', label: 'Social sections', tabs: models.map((m) => ({ key: m.key, label: m.label, badge: m.badge || undefined })), activeKey: tab, onSelect: go } : null,
  );
  const canShare = live && tab === 'friends' && snap.phase === 'ready' && Boolean(snap.data);
  const header = (
    <View style={styles.head}>
      <View style={styles.titleRow}>
        <AppText style={styles.title} accessibilityRole="header">{SOCIAL_TITLE}</AppText>
        {canShare ? <Button label={SOCIAL_SHARE_LINK} size="sm" variant="secondary" accessibilityLabel={FRIENDS_SHARE_LABEL} onPress={() => setLinkOpen(true)} testID="friends-share" /> : null}
      </View>
      {live && !pillOwnsTabs ? <SegmentedTabBar options={models.map((m) => ({ key: m.key, label: socialTabText(m) }))} active={tab} onChange={go} /> : null}
    </View>
  );
  if (tab === 'community') return <CommunityBody header={header} />;
  if (tab === 'chats' && live) return <FriendsFrame header={header}><SocialChats /></FriendsFrame>;
  return <FriendsTab store={store} snap={snap} header={header} linkOpen={linkOpen} onLinkClose={() => setLinkOpen(false)} onViewLeague={(code) => navigation.navigate('SimLobbyDetail', { code })} />;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    head: { gap: spacing.md },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    title: { flex: 1, fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
  });
}
