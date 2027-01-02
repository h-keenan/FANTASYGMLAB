import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PremiumLock from './PremiumLock';
import { FREE_LEAGUE_CAP_MESSAGE } from '../lib/freeLeagueCap';
import Button from './Button';
import HelpLink from './HelpLink';
import GlassCard from './GlassCard';
import PressableScale from './PressableScale';
import { classifyErrorMessage as classify } from '../lib/badDayCopy';
import { useOptionalAuth } from '../context/AuthContext';
import { navigationRef } from '../navigation/navigationRef';
import {
  LEAGUE_GONE_ACTION,
  LEAGUE_GONE_BODY,
  LEAGUE_GONE_TITLE,
  SESSION_EXPIRED_ACTION,
  SESSION_EXPIRED_BODY,
  SESSION_EXPIRED_TITLE,
  LOGIN_NEEDED_COPY,
  classifyErrorMessage,
  loginNeededFor,
} from '../lib/badDayCopy';
import { useThemeMode } from '../context/ThemeModeContext';
import { layout, spacing, type ThemeColors, FS } from '../theme';

/** A one-sentence title drops its full stop, like every other card title. */
function oneSentence(text: string): string {
  return text.endsWith('.') && !text.slice(0, -1).includes('. ') ? text.slice(0, -1) : text;
}

/** The catch-all cause lines ("Check your connection and try again.", "Try again in a moment."): true for a line that adds nothing to a one-row error. */
function isGenericCause(text: string): boolean {
  return classify(text) === 'offline' || /^(check your connection and )?try again( in a moment)?\.?$/i.test(text.trim()) || /check your connection/i.test(text);
}

/**
 * The one "didn't load" state (twin of web-next's ErrorState + ErrorCard): the same glass card as EmptyState, a bold line that
 * says in plain words what did not load, the reason in a quieter line and ONE button. "Try again" is the quiet outline; a step
 * that is not a retry (sign in again, reconnect, choose another league) keeps the main button. `compact` is one row for a
 * single failed module above content that is still on screen: the title on the left, a text "Try again" on the right, the
 * cause only when it says something.
 */
export default function ErrorState({
  title = "This didn't load",
  message,
  onRetry,
  retryLabel = 'Try again',
  compact = false,
}: {
  title?: string;
  message?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  /** Inline variant for an error above content that is still on screen. */
  compact?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const auth = useOptionalAuth();
  const kind = message ? classifyErrorMessage(message) : 'other';
  if (message === FREE_LEAGUE_CAP_MESSAGE) {
    return <PremiumLock title="Your Free plan includes one league" description={message} feature="free_league_cap" />;
  }
  const card = (testID: string | undefined, heading: string, line: string | null | undefined, action?: { label: string; onPress: () => void; main: boolean }) => (
    <GlassCard style={styles.card}>
      <View accessibilityRole="alert" testID={testID} style={styles.body}>
        <AppText style={styles.title}>{oneSentence(heading)}</AppText>
        {line ? <AppText style={styles.message}>{line}</AppText> : null}
        {action ? <Button label={action.label} onPress={action.onPress} variant={action.main ? 'primary' : 'secondary'} size="sm" style={styles.button} /> : null}
        <HelpLink context={{ topic: 'error_state', detail: message }} style={styles.help} />
      </View>
    </GlassCard>
  );
  // A saved Yahoo / private ESPN league whose login ended: "Try again" cannot fix it, so offer the connect step itself.
  // The connect flow ends by opening the league again, which loads it fresh.
  const loginPlatform = message ? loginNeededFor(message) : null;
  if (loginPlatform) {
    const copy = LOGIN_NEEDED_COPY[loginPlatform];
    return card(`error-state-login-${loginPlatform}`, copy.title, copy.body, {
      label: copy.action,
      main: true,
      onPress: () => {
        if (navigationRef.isReady()) navigationRef.navigate('Home', { openAddLeague: true, connectPlatform: loginPlatform });
      },
    });
  }
  // Bad days with a better next step than "Try again": the session ended (clean re-login) or the league is gone (pick another).
  if ((kind === 'session' || kind === 'league_gone') && !compact) {
    const session = kind === 'session';
    const goBack = () => {
      if (session) void auth?.signOut();
      else if (navigationRef.isReady()) navigationRef.navigate('Home');
    };
    return card(session ? 'error-state-session' : 'error-state-league-gone', session ? SESSION_EXPIRED_TITLE : LEAGUE_GONE_TITLE, session ? SESSION_EXPIRED_BODY : LEAGUE_GONE_BODY, {
      label: session ? SESSION_EXPIRED_ACTION : LEAGUE_GONE_ACTION,
      main: true,
      onPress: goBack,
    });
  }
  if (compact) {
    const cause = message && !isGenericCause(message) ? message : null;
    return (
      <GlassCard style={styles.row} padding="none">
        <View accessibilityRole="alert" style={styles.rowText}>
          <AppText style={styles.rowTitle}>{oneSentence(title)}</AppText>
          {cause ? <AppText style={styles.rowCause}>{cause}</AppText> : null}
        </View>
        {onRetry ? (
          <PressableScale onPress={onRetry} accessibilityRole="button" accessibilityLabel={retryLabel} style={styles.rowAction}>
            <AppText style={styles.rowActionText}>{retryLabel}</AppText>
          </PressableScale>
        ) : null}
      </GlassCard>
    );
  }
  return card(undefined, title, message, onRetry ? { label: retryLabel, onPress: onRetry, main: false } : undefined);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { alignSelf: 'stretch', paddingVertical: spacing.lg },
    body: { minWidth: 0, alignItems: 'flex-start', gap: spacing.xs },
    title: { fontSize: FS.titleSm, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
    message: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    button: { marginTop: spacing.sm, alignSelf: 'flex-start' },
    help: { alignSelf: 'flex-start' },
    row: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: layout.touchMin, paddingLeft: layout.cardPadding },
    rowText: { flex: 1, minWidth: 0, paddingVertical: spacing.sm },
    rowTitle: { fontSize: FS.bodySm, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
    rowCause: { fontSize: FS.caption, lineHeight: 16, color: colors.textSecondary },
    rowAction: { minHeight: layout.touchMin, paddingHorizontal: layout.cardPadding, alignItems: 'center', justifyContent: 'center' },
    rowActionText: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
  });
}
