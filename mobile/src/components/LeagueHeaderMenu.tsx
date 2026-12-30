import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import PressableScale from './PressableScale';
import EvaluationLensHeaderButton, { LENS_LABELS } from './EvaluationLensHeaderButton';
import GmStanceHeaderButton from './GmStanceHeaderButton';
import { LeagueSwitcher } from './LeagueSwitcherHeaderButton';
import { useGmStance } from '../context/GmStanceContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { TEAM_STANCE_OPTIONS } from '../lib/api';
import { headerContextFor, sportHasLens } from '../lib/headerContext.model';
import { requestOrbMenu, type OrbMenuRow } from '../lib/orbEvents';
import { radii, type ThemeColors } from '../theme';
import Icon from './Icon';

type Panel = 'switch' | 'lens' | 'stance' | null;

export interface LeagueMenuExtra {
  key: string;
  title: string;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  accessibilityLabel?: string;
}

/**
 * ONE header button for every league page (founder: "too many buttons close together"). It opens the app's one menu (GmOrb's
 * sheet) with this league's own rows first: Value view and Team direction with their current values, plus the page's extras
 * (Alerts, Trade History). Nothing was removed: the pickers are the same sheets, driven from the menu row.
 */
export default function LeagueHeaderMenu({
  leagueId,
  leagueName,
  sport,
  hideStance,
  extras,
}: {
  leagueId: string;
  leagueName: string;
  sport?: string | null;
  hideStance?: boolean;
  /** Page-specific extras (Alerts, Trade History) that used to sit beside the group. */
  extras?: LeagueMenuExtra[];
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { stance, isSet } = useGmStance(leagueId);
  const { lens } = useValuationLens(leagueId);
  const [panel, setPanel] = useState<Panel>(null);

  const hasLens = sportHasLens(headerContextFor(null, sport));
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  const stanceLabel = isSet ? TEAM_STANCE_OPTIONS.find((o) => o.value === stance)?.label ?? 'Balanced' : 'Balanced';
  const close = useCallback(() => setPanel(null), []);

  // The menu itself is the app's one sheet (GmOrb): switch league, all leagues, every page, Moves, Play, news, account. This
  // button adds this league's own rows at the top of it. Each opens its existing picker (still two taps at most).
  const open = () => {
    const rows: OrbMenuRow[] = [{ key: 'switch', title: 'Switch league or add one', iconName: 'swap-vertical', onPress: () => setPanel('switch') }];
    if (hasLens) rows.push({ key: 'lens', title: 'Value view', value: lensLabel, iconName: 'options-outline', onPress: () => setPanel('lens') });
    if (!hideStance) rows.push({ key: 'stance', title: 'Team direction', value: stanceLabel, iconName: 'compass-outline', onPress: () => setPanel('stance') });
    for (const extra of extras ?? []) rows.push({ key: extra.key, title: extra.title, iconName: extra.iconName, onPress: extra.onPress });
    requestOrbMenu(rows);
  };

  return (
    <>
      <PressableScale
        style={styles.button}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Menu"
        accessibilityHint="Switch league, all pages, value view and team direction"
        testID="header-league-menu"
        onPress={open}
      >
        <Icon name="more" size="md" color={colors.textPrimary} />
      </PressableScale>
      <LeagueSwitcher leagueId={leagueId} leagueName={leagueName} controlled={{ open: panel === 'switch', onClose: close }} />
      <EvaluationLensHeaderButton leagueId={leagueId} sport={sport} controlled={{ open: panel === 'lens', onClose: close }} />
      {hideStance ? null : <GmStanceHeaderButton leagueId={leagueId} controlled={{ open: panel === 'stance', onClose: close }} />}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    button: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: radii.pill,
      width: 44,
      height: 44,
    },
  });
}
