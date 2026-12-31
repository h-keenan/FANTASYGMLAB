import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import AppText from './AppText';
import Button from './Button';
import PressableScale from './PressableScale';
import { SkeletonRows } from './Skeleton';
import { useDialog } from './DialogHost';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, ApiError, type YahooLeagueOption } from '../lib/api';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import {
  YAHOO_CONNECT_LABEL,
  YAHOO_NO_LEAGUES,
  YAHOO_PICK_HEADING,
  YAHOO_CHECK_FAILED,
  YAHOO_UNAVAILABLE,
  YAHOO_WHY,
  parseYahooReturn,
  yahooNeedsConnect,
  yahooReasonMessage,
} from '../lib/yahooConnect';

/** Where the API callback sends the app after Yahoo's sign-in (modules/yahoo_connect.py APP_RETURN_URL). */
const YAHOO_APP_RETURN = 'fantasygmlab://yahoo';

type Phase = 'checking' | 'unavailable' | 'statusFailed' | 'connect' | 'loading' | 'pick';

/**
 * Yahoo half of the Add League sheet (EspnLeagueImport platform="yahoo"); web twin: components/YahooConnectStep.tsx.
 * Yahoo has no league-ID lookup: the user signs in with Yahoo in the system browser sheet (OAuth through the API
 * callback, which redirects to fantasygmlab://yahoo?status=...), then picks a league from their own list. `onPick`
 * hands the chosen league to the shared preview -> team -> save flow.
 */
export default function YahooConnectStep({ onPick, disabled }: { onPick: (league: YahooLeagueOption) => Promise<string | null>; disabled?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [phase, setPhase] = useState<Phase>('checking');
  const [message, setMessage] = useState<string | null>(null);
  const [leagues, setLeagues] = useState<YahooLeagueOption[]>([]);
  const [busy, setBusy] = useState(false);
  // The list could not be read (offline, server error): the pick phase offers Retry, never just a dead end with Disconnect.
  const [listFailed, setListFailed] = useState(false);
  const dialog = useDialog();

  const loadLeagues = useCallback(async () => {
    setPhase('loading');
    setListFailed(false);
    setMessage(null); // a new read replaces what the last one said
    try {
      const result = await api.listYahooLeagues();
      if (!result.ok) {
        setMessage(yahooReasonMessage(result.reason, result.message));
        setLeagues([]);
        setListFailed(!yahooNeedsConnect(result.reason));
        setPhase(yahooNeedsConnect(result.reason) ? 'connect' : 'pick');
        return;
      }
      setLeagues(result.leagues ?? []);
      setPhase('pick');
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : yahooReasonMessage('yahoo_unavailable'));
      setListFailed(true);
      setPhase('pick');
    }
  }, []);

  const [statusAttempt, setStatusAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api
      .getYahooStatus()
      .then((status) => {
        if (!live) return;
        if (!status.ok || !status.available) setPhase('unavailable');
        else if (status.connected) void loadLeagues();
        else setPhase('connect');
      })
      // The status request itself failed (offline): that is "could not check", with a Retry, not "Yahoo is unavailable".
      .catch(() => live && setPhase('statusFailed'));
    return () => {
      live = false;
    };
  }, [loadLeagues, statusAttempt]);

  const connect = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const start = await api.startYahooOAuth('app');
      if (!start.ok || !start.authorize_url) {
        setMessage(yahooReasonMessage(start.reason, start.message));
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(start.authorize_url, YAHOO_APP_RETURN);
      if (result.type !== 'success') return; // closed the sheet: stay on Connect
      const returned = parseYahooReturn(result.url);
      if (returned?.connected) await loadLeagues();
      else setMessage(yahooReasonMessage(returned?.reason ?? 'exchange_failed'));
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : yahooReasonMessage('yahoo_unavailable'));
    } finally {
      setBusy(false);
    }
  };

  /** Yahoo can refuse the sign-in after the list loaded: back to Connect with its message, since the list has no Connect button. */
  const pick = async (league: YahooLeagueOption) => {
    const reason = await onPick(league);
    if (!reason) return;
    setLeagues([]);
    setMessage(yahooReasonMessage(reason));
    setPhase('connect');
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      const result = await api.disconnectYahoo();
      if (result.ok) {
        setLeagues([]);
        setMessage(null);
        setPhase('connect');
      } else {
        setMessage(yahooReasonMessage(result.reason, result.message));
      }
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : yahooReasonMessage('yahoo_unavailable'));
    } finally {
      setBusy(false);
    }
  };

  if (phase === 'checking' || phase === 'loading') {
    return <SkeletonRows count={2} />;
  }
  if (phase === 'unavailable') {
    return <AppText style={styles.error}>{YAHOO_UNAVAILABLE}</AppText>;
  }
  if (phase === 'statusFailed') {
    return (
      <View testID="yahoo-status-failed">
        <AppText style={styles.error}>{YAHOO_CHECK_FAILED}</AppText>
        <Button label="Try again" variant="secondary" onPress={() => { setPhase('checking'); setStatusAttempt((n) => n + 1); }} />
      </View>
    );
  }
  if (phase === 'connect') {
    return (
      <View testID="yahoo-connect">
        <AppText style={styles.hint}>{YAHOO_WHY}</AppText>
        {message ? <AppText style={styles.error}>{message}</AppText> : null}
        {/* The shared Button shows a spinner while the sign-in is starting or open, so a tap always has a visible effect. */}
        <Button label={YAHOO_CONNECT_LABEL} onPress={() => void connect()} loading={busy} disabled={disabled} />
      </View>
    );
  }
  return (
    <View testID="yahoo-leagues">
      <AppText style={styles.kicker}>{YAHOO_PICK_HEADING}</AppText>
      {message ? <AppText style={styles.error}>{message}</AppText> : null}
      {leagues.length === 0 && !message ? <AppText style={styles.hint}>{YAHOO_NO_LEAGUES}</AppText> : null}
      {listFailed ? <Button label="Try again" variant="secondary" onPress={() => void loadLeagues()} testID="yahoo-retry" /> : null}
      {leagues.map((league) => (
        <PressableScale
          key={league.league_key}
          style={styles.leagueRow}
          disabled={disabled}
          onPress={() => void pick(league)}
          accessibilityRole="button"
          accessibilityLabel={league.name}
        >
          <AppText style={styles.leagueName}>{league.name}</AppText>
          <AppText style={styles.meta}>{`${league.season} season · ${league.team_count} teams`}</AppText>
        </PressableScale>
      ))}
      <Button
        label="Disconnect Yahoo"
        variant="ghost"
        disabled={busy}
        onPress={() =>
          dialog.confirm({
            title: 'Disconnect Yahoo?',
            message: 'Your saved Yahoo leagues stay in FantasyDesk but stop loading until you connect again.',
            actions: [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Disconnect', style: 'destructive', onPress: () => void disconnect() },
            ],
          })
        }
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    hint: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 18 },
    kicker: { ...typography.kicker, color: colors.textTertiary, marginBottom: spacing.xs },
    error: { fontSize: FS.label, color: colors.danger, marginBottom: spacing.sm, lineHeight: 18 },
    leagueRow: {
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    leagueName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
    meta: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  });
}
