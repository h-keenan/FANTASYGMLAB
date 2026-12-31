import ConfirmInPlace from './ConfirmInPlace';
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Button from './Button';

import AppText from './AppText';
import InfoToggle from './InfoToggle';
import Input from './Input';
import { useThemeMode } from '../context/ThemeModeContext';
import { ApiError, api } from '../lib/api';
import { OFFLINE_ERROR_MESSAGE } from '../lib/badDayCopy';
import { ESPN_COOKIE_STEPS, ESPN_LOGIN_ASK, ESPN_LOGIN_REFUSED, ESPN_LOGIN_REFUSED_ASK, ESPN_LOGIN_WHY, espnCredentialFailureMessage } from '../lib/leaguePlatform';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Connect an ESPN login (espn_s2 + SWID) so private ESPN leagues can be read.
 * Mirrors web-next's EspnLoginPanel. The values are sent once to
 * POST /v1/espn/credentials and never shown back; with a league id + season
 * the server proves them on that league first and saves nothing on failure.
 */
export function EspnLoginPanel({
  leagueId,
  season,
  refused = false,
  onConnected,
}: {
  leagueId?: string;
  season?: number;
  /** A login is saved but ESPN stopped accepting it: ask for fresh values instead of a first connect. */
  refused?: boolean;
  onConnected: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [espnS2, setEspnS2] = useState('');
  const [swid, setSwid] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    if (!espnS2.trim() || !swid.trim()) {
      setMessage('Paste both espn_s2 and SWID.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.saveEspnCredentials({ espnS2, swid, leagueId, season });
      if (!result?.ok) {
        setMessage(espnCredentialFailureMessage(result));
        return;
      }
      setEspnS2('');
      setSwid('');
      onConnected();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <View style={styles.titleRow}>
        <AppText style={[styles.title, styles.titleText]}>{refused ? ESPN_LOGIN_REFUSED_ASK : ESPN_LOGIN_ASK}</AppText>
        <InfoToggle open={showSteps} onPress={() => setShowSteps((value) => !value)} label="How the ESPN login works" />
      </View>
      {showSteps ? (
        <View style={styles.steps}>
          <AppText style={styles.hint}>{ESPN_LOGIN_WHY}</AppText>
          <AppText style={styles.stepsTitle}>How to find espn_s2 and SWID</AppText>
          {ESPN_COOKIE_STEPS.map((step, index) => (
            <AppText key={step} style={styles.hint}>
              {index + 1}. {step}
            </AppText>
          ))}
        </View>
      ) : null}
      <AppText style={styles.kicker}>espn_s2</AppText>
      <Input
        value={espnS2}
        onChangeText={setEspnS2}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        accessibilityLabel="espn_s2"
      />
      <AppText style={styles.kicker}>SWID</AppText>
      <Input
        value={swid}
        onChangeText={setSwid}
        placeholder="{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        accessibilityLabel="SWID"
      />
      {message ? <AppText style={styles.error}>{message}</AppText> : null}
      <Button label={leagueId ? 'Test on my league and connect' : 'Save ESPN login'} loading={busy} onPress={() => void submit()} style={styles.submit} />
    </View>
  );
}

/** One line: "ESPN login connected" + Remove. Renders nothing until a login is saved. */
export function EspnLoginStatus({ saved, refused = false, onRemoved }: { saved: boolean; refused?: boolean; onRemoved: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!saved) return null;
  const remove = async (): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.deleteEspnCredentials();
      if (result?.ok) {
        onRemoved();
        return true;
      }
      setMessage(espnCredentialFailureMessage(result));
      return false;
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.statusRow}>
      <AppText style={styles.hint}>{refused ? ESPN_LOGIN_REFUSED : 'ESPN login connected (private leagues can load).'}</AppText>
      <ConfirmInPlace
        variant="row"
        mode="ask"
        label="Remove ESPN login"
        prompt="Remove your ESPN login? Your private ESPN leagues stop loading until you connect again."
        confirmLabel="Remove"
        errorText="Could not remove it. Try again."
        disabled={busy}
        onConfirm={remove}
      />
      {message ? <AppText style={styles.error}>{message}</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    title: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    titleText: { flex: 1 },
    hint: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 19, marginBottom: spacing.xs },
    // A heading, not a link: the panel opens from the info button (same as the website), this line names the steps under it.
    stepsTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
    steps: { marginTop: spacing.sm },
    kicker: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, marginTop: spacing.sm, marginBottom: spacing.xs },
    error: { fontSize: FS.label, color: colors.danger, marginTop: spacing.sm, lineHeight: 18 },
    submit: { marginTop: spacing.md },
    statusRow: { marginBottom: spacing.sm },
  });
}
