import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import InjuryChip from './InjuryChip';
import PlayerAvatar from './PlayerAvatar';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import type { BasketballPick } from '../lib/basketball';
import { BB_ACCENT, BB_COPY, bbSheetView } from '../lib/basketballView';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** The orange primary button of basketball's own accent (the app's Button is cyan). Same 46pt pill as the mockup. */
export function BasketballPrimaryButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const { colors } = useThemeMode();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      testID={testID}
      style={{
        flex: 1,
        minHeight: 46,
        borderRadius: radii.pill,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.lg,
        backgroundColor: disabled ? colors.glassInset : BB_ACCENT.strong,
      }}
    >
      <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color: disabled ? colors.textTertiary : BB_ACCENT.ink }}>{label}</AppText>
    </PressableScale>
  );
}

/**
 * The pick sheet for one player: why we picked, the player's games as one-choice rows, "Keep our pick" and "Use my choice".
 * Twin of web components/BasketballPickSheet.tsx. Copy and rows come from lib/basketballView.ts.
 */
export default function BasketballPickSheet({
  pick,
  busy,
  error,
  onClose,
  onKeep,
  onChoose,
}: {
  pick: BasketballPick;
  busy: boolean;
  error: string;
  onClose: () => void;
  onKeep: (playerId: string) => void;
  onChoose: (playerId: string, gameId: string) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const view = bbSheetView(pick);
  const [chosen, setChosen] = useState<string | null>(pick.game?.game_id ?? null);
  const changed = chosen != null && chosen !== (pick.game?.game_id ?? null);
  const footer = (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.buttons}>
        {view.canKeep ? <BasketballPrimaryButton label={BB_COPY.keepOurPick} disabled={busy} onPress={() => onKeep(pick.player_id)} testID="basketball-keep" /> : null}
        {view.canKeep ? (
          <View style={{ flex: 1 }}>
            <Button label={BB_COPY.useMyChoice} variant="secondary" disabled={busy || !changed} onPress={() => chosen && onChoose(pick.player_id, chosen)} testID="basketball-choose" />
          </View>
        ) : (
          <BasketballPrimaryButton label={BB_COPY.useMyChoice} disabled={busy || !changed} onPress={() => chosen && onChoose(pick.player_id, chosen)} testID="basketball-choose" />
        )}
      </View>
      {error ? (
        <AppText style={styles.note} accessibilityRole="alert">{error}</AppText>
      ) : view.lockNote ? (
        <AppText style={[styles.note, { textAlign: 'center' }]}>{view.lockNote}</AppText>
      ) : null}
    </View>
  );
  return (
    <Sheet open onClose={onClose} title={view.name} description={view.meta} footer={footer} testID="basketball-pick-sheet">
      <View style={{ gap: spacing.md }}>
        <View style={styles.headRow}>
          <PlayerAvatar playerId={null} name={pick.name} position={pick.pos} size={40} />
          {view.chip ? <InjuryChip chip={view.chip} /> : null}
        </View>
        {view.why ? (
          <View style={styles.why}>
            <AppText style={styles.whyTitle}>{view.whyTitle}</AppText>
            <AppText style={styles.body}>{view.why}</AppText>
          </View>
        ) : null}
        <AppText style={styles.lead}>{BB_COPY.pickOneGame}</AppText>
        <View accessibilityRole="radiogroup" style={{ gap: spacing.sm }}>
          {view.rows.map((row) => {
            const selected = chosen === row.gameId;
            const disabled = !row.canPick && !row.isCurrent;
            return (
              <PressableScale
                key={row.gameId}
                onPress={() => setChosen(row.gameId)}
                disabled={disabled}
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected, disabled }}
                accessibilityLabel={`${row.day} ${row.rest}. ${row.note}${row.badge ? `. ${row.badge}` : ''}`}
                style={[styles.option, selected ? styles.optionOn : null, disabled ? { opacity: 0.5 } : null]}
                testID="basketball-option"
              >
                <AppText style={styles.day}>{row.day}</AppText>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText style={styles.optionTitle}>{row.rest}</AppText>
                  <AppText style={styles.note}>{row.note}</AppText>
                </View>
                {row.badge ? (
                  <View style={styles.badge}>
                    <AppText style={styles.badgeText}>{row.badge}</AppText>
                  </View>
                ) : null}
                <View style={[styles.radio, selected ? styles.radioOn : null]} />
              </PressableScale>
            );
          })}
        </View>
      </View>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    buttons: { flexDirection: 'row', gap: spacing.sm },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    why: { borderRadius: radii.md, borderWidth: 1, borderColor: BB_ACCENT.rim, backgroundColor: colors.glassInset, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    whyTitle: { fontSize: FS.label, fontWeight: '700', color: BB_ACCENT.accent },
    body: { fontSize: FS.body, color: colors.textPrimary },
    lead: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    note: { fontSize: FS.caption, color: colors.textTertiary },
    option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glassInset },
    optionOn: { borderColor: BB_ACCENT.accent, backgroundColor: BB_ACCENT.soft },
    day: { width: 40, fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    optionTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    badge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.pill, borderWidth: 1, borderColor: BB_ACCENT.accent, backgroundColor: BB_ACCENT.soft },
    badgeText: { fontSize: FS.caption, fontWeight: '700', color: BB_ACCENT.accent },
    radio: { width: 22, height: 22, borderRadius: radii.pill, borderWidth: 2, borderColor: colors.borderStrong },
    radioOn: { borderColor: BB_ACCENT.strong, backgroundColor: BB_ACCENT.strong },
  });
}
