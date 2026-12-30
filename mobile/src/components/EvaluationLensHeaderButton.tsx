import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import Icon from './Icon';
import PickerSheet from './PickerSheet';

import type { ValuationLens } from '../lib/api';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { headerContextFor, sportHasLens } from '../lib/headerContext.model';
import { radii, spacing, type ThemeColors, FS } from '../theme';

const LENS_OPTIONS: { value: ValuationLens; label: string; hint: string }[] = [
  { value: 'Dynasty', label: 'Dynasty', hint: 'Values future upside alongside this year.' },
  { value: 'Rebuild', label: 'Rebuild', hint: 'Weights youth and draft capital most heavily.' },
  { value: 'Non-Dynasty', label: 'Redraft', hint: 'Values this season only: future picks discounted.' },
];

/**
 * Trade Hub's counterpart to GmStanceHeaderButton — coridian_: "the
 * evaluation lens UI is wrong in the header," which turned out to mean it
 * didn't exist at all on mobile. The web app's Trade Hub renders "Strategy"
 * and "Evaluation" as two side-by-side selectboxes (app.py's trade_hub_setup
 * container); mobile only ever shipped the Strategy half (the Team
 * Situation pill — "GM Stance" pre-merge). This is the missing Evaluation
 * half, following the same compact
 * pill-plus-sheet pattern rather than reusing PlayersScreen's full
 * horizontal pill row, which doesn't fit in a nav header.
 *
 * Self-contained like GmStanceHeaderButton (just a leagueId prop, no
 * lens/onChange threaded in from the parent screen) — reads and writes the
 * one shared ValuationLensContext value for this league, so every screen
 * showing this button agrees on the same chosen lens instead of each one
 * defaulting to its own local "Dynasty" guess.
 */
export const LENS_LABELS = LENS_OPTIONS;

export default function EvaluationLensHeaderButton({
  leagueId,
  sport,
  controlled,
}: {
  leagueId: string;
  sport?: string | null;
  /** Opened from LeagueHeaderMenu: no button of its own. */
  controlled?: { open: boolean; onClose: () => void };
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { lens, setLens } = useValuationLens(leagueId);
  const [openLocal, setOpenLocal] = useState(false);
  const open = controlled ? controlled.open : openLocal;
  const setOpen = (next: boolean) => {
    if (controlled && !next) controlled.onClose();
    else setOpenLocal(next);
  };
  const current = LENS_OPTIONS.find((option) => option.value === lens);
  // The lens is a football idea: a sport without one omits the control. Football (and old rows with no sport) render exactly as before.
  if (!sportHasLens(headerContextFor(null, sport))) return null;

  return (
    <>
      {controlled ? null : (
        <PressableScale style={styles.button} onPress={() => setOpen(true)} hitSlop={8}>
          <AppText style={styles.buttonText} numberOfLines={1}>
            {current?.label ?? 'Dynasty'}
          </AppText>
          <Icon name="chevron-down" size="sm" color={colors.accent} />
        </PressableScale>
      )}
      <PickerSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Value view"
        description="How we put a value on players in trade ideas and grades. It is separate from your team direction."
        options={LENS_OPTIONS}
        value={lens}
        onPick={setLens}
      />
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accentMuted,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    minHeight: 44,
    justifyContent: 'center',
    maxWidth: 110,
  },
  buttonText: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary, flexShrink: 1 },
  });
}
