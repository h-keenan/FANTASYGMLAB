import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import PickerSheet from './PickerSheet';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SkeletonText } from './Skeleton';
import { useAuth } from '../context/AuthContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, ApiError } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { loadData } from '../lib/loadState';
import {
  SETTINGS_COPY,
  pickerTitle,
  resetChoice,
  segmentOptions,
  settingRowView,
  type SettingRow,
  type SettingsCheck,
} from '../lib/leagueSettingsCheck';
import { useAfterLeagueSettingsSaved } from '../lib/leagueSettingsRefresh';
import { useRefreshableLoad } from '../lib/useRefreshableLoad';
import { FS, fontWeights, spacing } from '../theme';

const RESET_KEY = '__reset__';

/** A league the plan does not cover answers 402 or 403 on this read: say so plainly instead of a broken screen. */
function isLocked(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 402 || error.status === 403);
}

export function useLeagueSettingsCheck(leagueId: string) {
  const [locked, setLocked] = useState(false);
  const load = useRefreshableLoad<SettingsCheck | null>(
    async () => {
      try {
        return await api.getLeagueSettingsCheck(leagueId);
      } catch (error) {
        setLocked(isLocked(error));
        throw error;
      }
    },
    leagueId,
    0,
    (error) => (isLocked(error) ? SETTINGS_COPY.lockedLeague : toUserErrorMessage(error, SETTINGS_COPY.loadFailed)),
  );
  return { load, locked };
}

/** True when the server has nothing to show (an older server): the screen hides the whole settings place for it. */
export function settingsCheckAbsent(read: ReturnType<typeof useLeagueSettingsCheck>): boolean {
  const data = loadData(read.load.state);
  return read.load.state.status === 'ready' && (!data || data.rows.length === 0);
}

/**
 * The "League settings" rows for one league: value, where it came from, and Change (the shared PickerSheet; plus "Use what we
 * read" / "Use our guess" when the answer is the person's own). An older server has no check: nothing renders.
 * Web twin: components/LeagueSettingsList.tsx.
 */
export default function LeagueSettingsList({ leagueId, read }: { leagueId: string; read: ReturnType<typeof useLeagueSettingsCheck> }) {
  const { colors } = useThemeMode();
  const { session } = useAuth();
  const afterSaved = useAfterLeagueSettingsSaved(leagueId);
  const [fresh, setFresh] = useState<{ leagueId: string; check: SettingsCheck } | null>(null);
  const [editing, setEditing] = useState<SettingRow | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; value: string | null } | null>(null);
  const { load, locked } = read;

  if (!session) return <AppText style={{ fontSize: FS.bodySm, color: colors.textSecondary }}>{SETTINGS_COPY.signedOut}</AppText>;
  if (load.state.status === 'loading') return <SkeletonText lines={4} label="League settings" />;
  if (load.state.status === 'error') {
    return locked ? (
      <AppText accessibilityRole="alert" style={{ fontSize: FS.bodySm, color: colors.textSecondary }}>
        {load.state.message}
      </AppText>
    ) : (
      <ErrorState compact title="Couldn't load your league settings" message={load.state.message} onRetry={load.retry} />
    );
  }
  const check = fresh?.leagueId === leagueId ? fresh.check : loadData(load.state);
  if (!check || check.rows.length === 0) return null;

  const save = async (key: string, value: string | null) => {
    const row = check.rows.find((candidate) => candidate.key === key);
    if (!row || saving) return;
    const option = value === null ? null : row.options?.find((candidate) => String(candidate.value) === value);
    setSaving(key);
    setFailed(null);
    try {
      const next = await api.saveLeagueSettingsCheck(leagueId, { answers: { [key]: option ? option.value : null } });
      if (!next) throw new Error('no_answer');
      setFresh({ leagueId, check: next });
      afterSaved();
    } catch {
      setFailed({ key, value });
    } finally {
      setSaving(null);
    }
  };

  const reset = editing ? resetChoice(editing, check) : null;
  const pickerOptions = editing
    ? [...segmentOptions(editing).map((option) => ({ value: option.key, label: option.label })), ...(reset ? [{ value: RESET_KEY, label: reset.label }] : [])]
    : [];

  return (
    <View style={styles.list} testID="league-settings-list">
      {load.state.status === 'ready' && load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
      {check.rows.map((row, i) => {
        const view = settingRowView(row);
        return (
          <View key={row.key} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassDivider }]}>
            <View style={styles.text}>
              <AppText style={{ fontSize: FS.body, fontWeight: fontWeights.bold, color: colors.textPrimary }}>{view.title}</AppText>
              <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{view.source}</AppText>
            </View>
            <AppText style={{ fontSize: FS.bodySm, fontWeight: fontWeights.bold, color: colors.textPrimary }}>{saving === row.key ? 'Saving…' : view.value}</AppText>
            {view.canChange ? (
              <Button
                label={SETTINGS_COPY.change}
                variant="ghost"
                size="sm"
                disabled={saving !== null}
                onPress={() => setEditing(row)}
                accessibilityLabel={`${SETTINGS_COPY.change} ${view.title}. Now ${view.value}`}
                testID={`league-settings-change-${row.key}`}
              />
            ) : null}
          </View>
        );
      })}
      {failed ? <RefreshFailedStrip text={SETTINGS_COPY.saveFailed} onRetry={() => void save(failed.key, failed.value)} testID="league-settings-save-failed" /> : null}
      <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{SETTINGS_COPY.footnote}</AppText>
      {editing ? (
        <PickerSheet
          open
          onClose={() => setEditing(null)}
          title={pickerTitle(editing)}
          description={editing.help ?? undefined}
          options={pickerOptions}
          value={editing.source === 'you' && editing.value !== null ? String(editing.value) : null}
          onPick={(value) => void save(editing.key, value === RESET_KEY ? null : value)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingVertical: spacing.xs },
  text: { flex: 1, minWidth: 0 },
});
