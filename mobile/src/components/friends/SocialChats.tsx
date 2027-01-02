import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../AppText';
import Button from '../Button';
import EmptyState from '../EmptyState';
import ErrorState from '../ErrorState';
import LeagueCrest from '../LeagueCrest';
import { SkeletonList } from '../Skeleton';
import Tag from '../Tag';
import { ListRow, Surface } from '../kit';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import { publishChatUnread } from '../../lib/friendsCountStore';
import {
  SOCIAL_CHATS_EMPTY_BODY,
  SOCIAL_CHATS_EMPTY_BUTTON,
  SOCIAL_CHATS_EMPTY_TITLE,
  SOCIAL_CHATS_ERROR,
  SOCIAL_CHATS_OFF,
  chatRowLabel,
  chatRowLine,
  chatTimeLabel,
  chatUnreadLabel,
  socialChatsView,
  type SocialChatsData,
} from '../../lib/simSocial';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { FS, spacing, type ThemeColors } from '../../theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * The Chats tab: every friends league you are in that has chat, newest activity first (one request). A row opens that league's chat; a person
 * who has not accepted the chat terms sees the rows with no message text and lands on the chat's own first-time step. Web twin:
 * web-next/src/components/friends/SocialChats.tsx.
 */
export function SocialChats() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<Nav>();
  const [data, setData] = useState<SocialChatsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => {
        setFailed(false);
        return api.getSocialChats();
      })
      .then((res) => {
        if (!live) return;
        if (res.ok && res.chats) publishChatUnread(res.unread ?? 0);
        if (res.ok && res.chats) setData({ chats: res.chats, unread: res.unread ?? 0, chat_on: res.chat_on !== false, terms_needed: Boolean(res.terms_needed) });
        else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  if (failed) return <ErrorState compact message={SOCIAL_CHATS_ERROR} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <SkeletonList label="Loading chats" count={3} />;
  const view = socialChatsView(data);
  if (view === 'off') return <EmptyState title={SOCIAL_CHATS_OFF} />;
  if (view === 'empty') {
    return (
      <Surface testID="social-chats-empty">
        <View style={styles.stack}>
          <AppText style={styles.strong}>{SOCIAL_CHATS_EMPTY_TITLE}</AppText>
          <AppText style={styles.muted}>{SOCIAL_CHATS_EMPTY_BODY}</AppText>
          <Button label={SOCIAL_CHATS_EMPTY_BUTTON} onPress={() => navigation.navigate('SimLobbyCreate')} />
        </View>
      </Surface>
    );
  }
  const now = new Date();
  return (
    <Surface padding="none" testID="social-chats">
      {data.chats.map((c) => {
        const unread = chatUnreadLabel(c.unread);
        const time = data.terms_needed || !c.last ? '' : chatTimeLabel(c.at, now);
        return (
          <ListRow
            key={c.league_id}
            avatar={<LeagueCrest leagueId={c.league_id} name={c.name} size={40} />}
            title={c.name}
            subtitle={chatRowLine(c, data.terms_needed)}
            trailing={
              unread || time ? (
                <View style={styles.trailing}>
                  {time ? <AppText style={styles.small}>{time}</AppText> : null}
                  {unread ? <Tag label={unread} tone="accent" count /> : null}
                </View>
              ) : undefined
            }
            chevron={false}
            onPress={() => navigation.navigate('SimLeagueChat', { id: c.league_id })}
            accessibilityLabel={chatRowLabel(c, data.terms_needed)}
          />
        );
      })}
    </Surface>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    strong: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    small: { fontSize: FS.label, color: colors.textSecondary },
    trailing: { alignItems: 'flex-end', gap: spacing.xs },
  });
}
