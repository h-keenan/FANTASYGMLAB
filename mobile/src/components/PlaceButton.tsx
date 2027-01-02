import React, { useMemo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PlaceCrest from './PlaceCrest';
import PressableScale from './PressableScale';
import { LENS_LABELS } from './EvaluationLensHeaderButton';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { headerSportEntry, showSportSwitcher } from '../lib/headerContext.model.ts';
import { placeButton, type Place } from '../lib/headerPlace.ts';
import { simLeagueInfo } from '../lib/placeSwitcher.ts';
import { useSwitcherSources } from '../lib/useSwitcherSources';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * THE header button: where you are, and the way to somewhere else. Crest, name and a short line under it ("Dynasty, 12 teams"); on the Sim
 * home "Fantasy Sim"; in a shared Sim league its name with "Fantasy Sim, friends"; outside any league "Your leagues". One tap opens the
 * switcher (components/PlaceSwitcherSheet.tsx). `compact` is the crest alone, for pages whose header keeps its title. Web twin: components/PlaceButton.tsx.
 */
export default function PlaceButton({ place, onOpen, compact = false, sport }: { place: Place; onOpen: () => void; compact?: boolean; sport?: string | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Under 400pt a long league name takes two lines (web: `narrow-clamp-2`), not one line cut short; the accessible name is the whole name.
  const narrow = useWindowDimensions().width < 400;
  const leagueId = place.kind === 'league' ? place.leagueId : '';
  const { lens } = useValuationLens(leagueId);
  const { sources } = useSwitcherSources(place.kind === 'simLeague');
  const sim = place.kind === 'simLeague' ? simLeagueInfo(sources, place.id) : null;
  const sportEntry = showSportSwitcher() ? headerSportEntry(sport || 'football') : undefined;
  const hasLens = place.kind !== 'league' || (headerSportEntry(sport || 'football')?.hasLens ?? true);
  const lensLabel = hasLens ? LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty' : null;
  const model = placeButton(place, { lensLabel, sportLabel: sportEntry?.label ?? null, simName: sim?.name ?? null, simKind: sim?.kind ?? null, simCrest: sim?.crest ?? null });
  const button = { onPress: onOpen, accessibilityRole: 'button', accessibilityLabel: model.ariaLabel, accessibilityHint: 'Opens your leagues and Fantasy Sim', testID: 'header-place-button' } as const;
  if (compact) {
    return (
      <PressableScale {...button} style={styles.crest}>
        <PlaceCrest crest={model.crest} name={model.title} size={28} />
      </PressableScale>
    );
  }
  return (
    <PressableScale {...button} style={styles.identity}>
      <PlaceCrest crest={model.crest} name={model.title} size={32} />
      <View style={styles.text}>
        <AppText style={styles.name} numberOfLines={narrow ? 2 : 1} maxFontSizeMultiplier={1.2}>
          {model.title}
        </AppText>
        <View style={styles.lineRow}>
          {model.line ? (
            <AppText style={styles.line} maxFontSizeMultiplier={1.2}>
              {model.line}
            </AppText>
          ) : null}
          <Icon name="chevron-down" size="sm" color={colors.textSecondary} />
        </View>
      </View>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    crest: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, maxWidth: '100%' },
    text: { flexShrink: 1, minWidth: 0 },
    name: { fontSize: FS.titleSm, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
    lineRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    line: { fontSize: FS.caption, lineHeight: 15, fontWeight: '600', color: colors.textSecondary },
  });
}
