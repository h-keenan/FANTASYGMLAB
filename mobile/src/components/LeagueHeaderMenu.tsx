import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StackActions } from '@react-navigation/routers';

import AppText from './AppText';
import GlassCard from './GlassCard';
import IconCircle from './IconCircle';
import ListRow from './ListRow';
import PressableScale from './PressableScale';
import EvaluationLensHeaderButton, { LENS_LABELS } from './EvaluationLensHeaderButton';
import GmStanceHeaderButton from './GmStanceHeaderButton';
import { LeagueSwitcher } from './LeagueSwitcherHeaderButton';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { useGmStance } from '../context/GmStanceContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { TEAM_STANCE_OPTIONS } from '../lib/api';
import { headerContextFor, sportHasLens } from '../lib/headerContext.model';
import { navigationRef } from '../navigation/navigationRef';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';

type Panel = 'menu' | 'switch' | 'lens' | 'stance' | null;

export interface LeagueMenuExtra {
  key: string;
  title: string;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  accessibilityLabel?: string;
}

/**
 * ONE header button for every league page (founder: "too many buttons close together"). It used to be four round or pill
 * controls in a row (home, switch league, value view, team direction) that crushed the league name. Now the header carries
 * this single 44pt button; its sheet lists the same four things with their current values, each one tap more to open the
 * existing picker (two taps at most). Nothing was removed: the pickers are the same sheets, driven from here.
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const hasLens = sportHasLens(headerContextFor(null, sport));
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  const stanceLabel = isSet ? TEAM_STANCE_OPTIONS.find((o) => o.value === stance)?.label ?? 'Balanced' : 'Balanced';

  // iOS will not present a second modal while the first is still closing, so the next panel opens after a short beat.
  const goTo = useCallback((next: Exclude<Panel, 'menu' | null>) => {
    setPanel(null);
    timer.current = setTimeout(() => setPanel(next), 300);
  }, []);
  const close = useCallback(() => setPanel(null), []);

  return (
    <>
      <PressableScale
        style={styles.button}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="League menu"
        accessibilityHint="Home, switch league, value view and team direction"
        testID="header-league-menu"
        onPress={() => setPanel('menu')}
      >
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.textPrimary} />
      </PressableScale>
      <SheetModal visible={panel === 'menu'} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          <SwipeDismissCard style={styles.sheet} onDismiss={close}>
            <AppText style={styles.title} numberOfLines={2}>{leagueName}</AppText>
            <GlassCard padding="none">
              <ListRow
                avatar={<IconCircle name="home-outline" color={colors.textSecondary} size={36} iconSize={18} />}
                title="Back to The Desk"
                accessibilityLabel="Back to The Desk"
                testID="header-desk"
                onPress={() => {
                  setPanel(null);
                  if (navigationRef.isReady()) navigationRef.dispatch(StackActions.popTo('Desk'));
                }}
              />
              <ListRow
                avatar={<IconCircle name="swap-vertical" color={colors.textSecondary} size={36} iconSize={18} />}
                title="Switch league"
                accessibilityLabel="Switch league"
                onPress={() => goTo('switch')}
              />
              {hasLens ? (
                <ListRow
                  avatar={<IconCircle name="options-outline" color={colors.textSecondary} size={36} iconSize={18} />}
                  title="Value view"
                  value={lensLabel}
                  accessibilityLabel={`Value view, ${lensLabel}`}
                  onPress={() => goTo('lens')}
                />
              ) : null}
              {hideStance ? null : (
                <ListRow
                  avatar={<IconCircle name="compass-outline" color={colors.textSecondary} size={36} iconSize={18} />}
                  title="Team direction"
                  value={stanceLabel}
                  accessibilityLabel={`Team direction, ${stanceLabel}`}
                  onPress={() => goTo('stance')}
                />
              )}
              {(extras ?? []).map((extra, i, all) => (
                <ListRow
                  key={extra.key}
                  divider={i < all.length - 1}
                  avatar={<IconCircle name={extra.iconName} color={colors.textSecondary} size={36} iconSize={18} />}
                  title={extra.title}
                  accessibilityLabel={extra.accessibilityLabel ?? extra.title}
                  onPress={() => {
                    setPanel(null);
                    extra.onPress();
                  }}
                />
              ))}
            </GlassCard>
          </SwipeDismissCard>
        </Pressable>
      </SheetModal>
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
    backdrop: { flex: 1, backgroundColor: scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.backgroundElevated,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
  });
}
