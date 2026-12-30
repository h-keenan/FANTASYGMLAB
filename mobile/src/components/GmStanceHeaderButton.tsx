import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import Icon from './Icon';
import PickerSheet from './PickerSheet';

import { TEAM_STANCE_OPTIONS } from '../lib/api';
import { useGmStance } from '../context/GmStanceContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * A single header-mounted stance switcher, shared by every screen that
 * reads/writes Team Situation (League Overview, Trade Hub, Trade Analyzer)
 * — coridian_ asked for "one button in the header" instead of stance living
 * only as in-page pills on some screens and nowhere on others. Reads/writes
 * through GmStanceContext, so a change here is instantly visible on every
 * other screen already showing this league's stance.
 *
 * GM Stance / Team Situation merge (product decision, 2026-09-26): this
 * used to be a five-option "GM Stance" picker (Contender/Fringe
 * Contender/Retool/Rebuild/Tank) backed by its own now-retired storage.
 * It's now Team Situation's three-option picker (Rebuilding/Competing/
 * Balanced) — the SAME control TeamStanceScreen's dedicated "Team
 * Situation" screen offers — and it now genuinely drives real trade/lineup
 * valuation adjustments, not just rationale framing. Team Situation has no
 * "unset"/"Reset to Auto" concept, so that affordance is gone too: a
 * league with nothing declared just shows the Balanced fallback.
 *
 * The *only* stance control: the in-page pill rows some screens used to
 * carry were left behind when this was added, and each wrote to the same
 * shared context, so League Overview showed two live copies of the same
 * control at once ("glitchy" per coridian_'s screenshot).
 */
export default function GmStanceHeaderButton({
  leagueId,
  controlled,
}: {
  leagueId: string;
  /** Opened from LeagueHeaderMenu: no button of its own. */
  controlled?: { open: boolean; onClose: () => void };
}) {
  const { stance, isSet, setStance } = useGmStance(leagueId);
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [openLocal, setOpenLocal] = useState(false);
  const open = controlled ? controlled.open : openLocal;
  const setOpen = (next: boolean) => {
    if (controlled && !next) controlled.onClose();
    else setOpenLocal(next);
  };
  const current = TEAM_STANCE_OPTIONS.find((option) => option.value === stance);

  return (
    <>
      {controlled ? null : (
        <PressableScale style={styles.button} onPress={() => setOpen(true)} hitSlop={8}>
          <AppText style={styles.buttonText} numberOfLines={1}>
            {isSet ? current?.label ?? 'Balanced' : 'Balanced'}
          </AppText>
          <Icon name="chevron-down" size="sm" color={colors.accent} />
        </PressableScale>
      )}
      <PickerSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Team direction"
        description={
          isSet
            ? 'Are you building for now or for later? Trade ideas, trade grades and Today tips lean that way. We remember it for this league.'
            : 'Not set yet. We treat this league as Balanced until you pick one.'
        }
        options={TEAM_STANCE_OPTIONS.map((option) => ({ value: option.value, label: option.label, hint: option.description }))}
        value={isSet && stance ? stance : null}
        onPick={setStance}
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
    maxWidth: 150,
  },
  // accentOnTint: sits on this button's own accentMuted fill, where plain
  // accent falls under AA on light mode (color-system audit, 2026-09-25).
  buttonText: { fontSize: FS.label, fontWeight: '700', color: colors.accentOnTint, flexShrink: 1 },
  });
}
