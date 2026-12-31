import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import LeagueCrest from './LeagueCrest';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  ARCHIVED_MANAGE_LABEL,
  REPLACE_CONFIRM_LABEL,
  openLeagueLabel,
  replaceConfirmBody,
  replaceConfirmTitle,
  replaceTargetLabel,
  slotLeagueLabel,
  slotLeagueName,
  slotsFullBody,
  slotsFullTitle,
  type LeagueSlots,
} from '../lib/leagueSlots';
import { FS, LINK_HIT_SLOP, radii, spacing, typography, type ThemeColors } from '../theme';

/**
 * Add a league when every league spot is used (twin of web-next's components/LeagueReplacePanel.tsx): says so before anything is
 * saved, names the league that uses the spot ("archived" when it is), and offers open, replace with the league just picked, or
 * upgrade. Replace asks once, naming both leagues, then makes ONE save call; the server removes the old league only after the new one saved.
 */
export default function LeagueReplacePanel({
  slots,
  newLeagueName,
  busy,
  error,
  onReplace,
  onOpen,
  onUpgrade,
  onManageArchived,
}: {
  slots: Extract<LeagueSlots, { kind: 'full' }>;
  /** The league the person picked; null until they pick one. */
  newLeagueName: string | null;
  busy: boolean;
  error: string | null;
  onReplace: (replaceLeagueId: string, replaceName: string) => void;
  onOpen: (leagueId: string, leagueName: string) => void;
  onUpgrade: () => void;
  onManageArchived: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [targetId, setTargetId] = useState<string | null>(slots.leagues.length === 1 ? slots.leagues[0].league_id : null);
  const [confirming, setConfirming] = useState(false);
  const target = slots.leagues.find((l) => l.league_id === targetId) ?? null;
  const oldName = target ? slotLeagueName(target) : '';

  return (
    <View style={styles.card} testID="league-replace-panel">
      <AppText style={styles.title}>{slotsFullTitle(slots)}</AppText>
      <AppText style={styles.body}>{slotsFullBody(slots)}</AppText>
      {slots.leagues.map((league) => {
        const on = league.league_id === targetId;
        return (
          <PressableScale
            key={league.league_id}
            accessibilityRole={slots.leagues.length > 1 ? 'radio' : 'text'}
            accessibilityState={slots.leagues.length > 1 ? { checked: on } : undefined}
            accessibilityLabel={slotLeagueLabel(league)}
            style={[styles.row, on && styles.rowOn]}
            onPress={() => {
              setTargetId(league.league_id);
              setConfirming(false);
            }}
          >
            <LeagueCrest leagueId={league.league_id} name={league.league_name} size={32} />
            <AppText style={styles.rowName}>{slotLeagueLabel(league)}</AppText>
          </PressableScale>
        );
      })}
      {confirming && target && newLeagueName ? (
        <View style={styles.confirm}>
          <AppText style={styles.confirmTitle}>{replaceConfirmTitle(oldName, newLeagueName)}</AppText>
          <AppText style={styles.body}>{replaceConfirmBody(oldName)}</AppText>
          <View style={styles.confirmRow}>
            <Button label={REPLACE_CONFIRM_LABEL} variant="danger" size="sm" loading={busy} onPress={() => onReplace(target.league_id, oldName)} />
            <Button label="Cancel" variant="secondary" size="sm" disabled={busy} onPress={() => setConfirming(false)} />
          </View>
        </View>
      ) : (
        <Button
          label={target ? replaceTargetLabel(target) : 'Pick the league to replace'}
          disabled={!target || !newLeagueName}
          onPress={() => setConfirming(true)}
        />
      )}
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
      <View style={styles.links}>
        {target && !target.archived ? (
          <PressableScale accessibilityRole="button" hitSlop={LINK_HIT_SLOP} onPress={() => onOpen(target.league_id, oldName)}>
            <AppText style={styles.link}>{openLeagueLabel(target)}</AppText>
          </PressableScale>
        ) : null}
        {target?.archived ? (
          <PressableScale accessibilityRole="button" hitSlop={LINK_HIT_SLOP} onPress={onManageArchived}>
            <AppText style={styles.link}>{ARCHIVED_MANAGE_LABEL}</AppText>
          </PressableScale>
        ) : null}
        {!slots.isPro ? (
          <PressableScale accessibilityRole="button" hitSlop={LINK_HIT_SLOP} onPress={onUpgrade}>
            <AppText style={[styles.link, { color: colors.premium }]}>Upgrade</AppText>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 3, borderLeftColor: colors.premium },
    title: { ...typography.body, fontWeight: '700' as const, color: colors.textPrimary },
    body: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
    rowOn: { borderColor: colors.accent },
    rowName: { flex: 1, fontWeight: '700', color: colors.textPrimary },
    confirm: { gap: spacing.xs },
    confirmTitle: { fontWeight: '700', color: colors.textPrimary },
    confirmRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
    error: { fontSize: FS.label, color: colors.warning, lineHeight: 18 },
    links: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' },
    link: { fontWeight: '700', color: colors.accent, fontSize: FS.label },
  });
}
