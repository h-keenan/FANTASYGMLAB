import React from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ListRow from './ListRow';
import { SimFace } from './SimHomeParts';
import { SimRosterLine, SimSheet, SimToneBadge } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SimGamePlayer } from '../lib/simGame';
import {
  BACKUP_AUTOMATIC,
  BACKUP_CHANGE,
  BACKUP_LABEL,
  BACKUP_SHEET_EMPTY,
  backupSummary,
  recapRowAutosub,
  slotAutosubSpoken,
  type SimRecapSubFields,
  type SimRowAutosub,
  type SimSlotAutosub,
} from '../lib/simAutosub';
import { FS, spacing } from '../theme';

/**
 * Autosub pieces shared by the lineup and the recap. Everything they show comes from the server's words (lib/simAutosub.ts); a missing
 * field means the caller draws none of them. Twin of web-next/src/components/SimAutosubParts.tsx.
 */

/** The one extra line under a lineup row: "Sub: A. Keller Jr." (green), "Backup: E. Stone", or "No sub available". A small avatar names the player. */
export function SimSubLine({ line, starterName }: { line: SimRowAutosub; starterName: string }) {
  const { colors } = useThemeMode();
  const { width } = useWindowDimensions(); // under 360 the name needs the room more than the circle does (same as the website)
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs, flexShrink: 1 }}
      accessible
      accessibilityLabel={slotAutosubSpoken(starterName, line)}
      testID="autosub-line"
    >
      {line.player && width >= 360 ? <SimFace player={{ id: line.player.id, name: line.player.name, pos: line.player.pos as SimGamePlayer['pos'], team: line.player.team ?? null, headshot_id: line.player.headshot_id }} size={24} /> : null}
      <AppText style={{ flexShrink: 1, fontSize: FS.label, fontWeight: '700', color: line.kind === 'sub' ? colors.success : colors.textSecondary }}>{line.text}</AppText>
    </View>
  );
}

/** The Backup line of an open lineup row: the chosen name, "Auto: <name>" or "Auto", and one Change link (44pt). */
export function SimBackupLine({ slot, starterName, locked, onChange }: { slot: SimSlotAutosub; starterName: string; locked?: boolean; onChange: () => void }) {
  const { colors } = useThemeMode();
  const summary = backupSummary(slot);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, width: '100%' }} testID="backup-line">
      <View style={{ flexShrink: 1 }}>
        <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary }}>{BACKUP_LABEL}</AppText>
        <AppText style={{ fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary }} testID="backup-text">{summary.text}</AppText>
      </View>
      {locked ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${BACKUP_CHANGE} backup for ${starterName}`}
          onPress={onChange}
          style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm }}
          testID="backup-change"
        >
          <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color: colors.accent }}>{BACKUP_CHANGE}</AppText>
        </Pressable>
      )}
    </View>
  );
}

/** The existing player picker sheet, limited to bench players who fit the spot, plus "Automatic" (which sends null). */
export function SimBackupSheet({ starter, slotLabel, candidates, currentId, week, onPick, onClose }: { starter: SimGamePlayer; slotLabel: string; candidates: SimGamePlayer[]; currentId: string | null; week?: number | null; onPick: (backup: string | null) => void; onClose: () => void }) {
  const { colors } = useThemeMode();
  return (
    <SimSheet title={`Backup for ${starter.name} (${slotLabel})`} onClose={onClose}>
      <ListRow
        title={BACKUP_AUTOMATIC}
        subtitle="The best bench player at this spot who plays"
        trailing={currentId == null ? <SimToneBadge label="Chosen" tone="accent" /> : undefined}
        onPress={() => onPick(null)}
        accessibilityLabel={`${BACKUP_AUTOMATIC}${currentId == null ? ', chosen' : ''}`}
        testID="backup-automatic"
      />
      {candidates.length === 0 ? (
        <AppText style={{ fontSize: FS.bodySm, color: colors.textTertiary }}>{BACKUP_SHEET_EMPTY}</AppText>
      ) : (
        candidates.map((player) => (
          <SimRosterLine
            key={player.id}
            player={player}
            week={week}
            trailing={<Button size="sm" label={player.id === currentId ? 'Chosen' : 'Pick'} accessibilityLabel={`${player.id === currentId ? 'Chosen' : 'Pick'} ${player.name}`} disabled={player.id === currentId} onPress={() => onPick(player.id)} />}
          />
        ))
      )}
    </SimSheet>
  );
}

/** A recap row's autosub words: a green "Sub" tag and "In for M. Ross, out (ankle)", or "No sub available". Nothing for any other row. */
export function SimRecapSubNote({ row }: { row: SimRecapSubFields }) {
  const { colors } = useThemeMode();
  const auto = recapRowAutosub(row);
  if (!auto) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.xs }} testID="recap-sub-note">
      {auto.tag ? <SimToneBadge label={auto.tag} tone="success" /> : null}
      <AppText style={{ flexShrink: 1, fontSize: FS.label, fontWeight: '600', color: auto.tone === 'success' ? colors.success : colors.textSecondary }}>{auto.note}</AppText>
    </View>
  );
}
