import React, { useMemo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import ProductTile, { useProductColor } from './ProductTile';
import PressableScale from './PressableScale';
import { LENS_LABELS } from './EvaluationLensHeaderButton';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { headerSportEntry } from '../lib/headerContext.model.ts';
import { placeButton, type Place } from '../lib/headerPlace.ts';
import { simLeagueInfo } from '../lib/placeSwitcher.ts';
import { useSwitcherSources } from '../lib/useSwitcherSources';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * THE header button: where you are, and the way to somewhere else. A product tile (football, the controller for every Fantasy Sim place, basketball
 * for a basketball league), the name, and a short line naming the product first in its colour ("Football · Dynasty", "Fantasy Sim · Friends");
 * on the Sim home "Fantasy Sim"; outside any league "Your leagues, Football". One tap opens the
 * switcher (components/PlaceSwitcherSheet.tsx). `compact` is the same tile alone, for pages whose header keeps its title. Web twin: components/PlaceButton.tsx.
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
  const hasLens = place.kind !== 'league' || (headerSportEntry(sport || 'football')?.hasLens ?? true);
  const lensLabel = hasLens ? LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty' : null;
  const model = placeButton(place, { lensLabel, sport: sport || null, simName: sim?.name ?? null, simKind: sim?.kind ?? null, simCrest: sim?.crest ?? null });
  const productColor = useProductColor(model.product);
  const button = { onPress: onOpen, accessibilityRole: 'button', accessibilityLabel: model.ariaLabel, accessibilityHint: 'Opens your leagues and Fantasy Sim', testID: 'header-place-button' } as const;
  if (compact) {
    return (
      <PressableScale {...button} style={styles.crest}>
        <ProductTile product={model.product} />
      </PressableScale>
    );
  }
  return (
    <PressableScale {...button} style={styles.identity}>
      <ProductTile product={model.product} />
      <View style={styles.text}>
        <AppText style={styles.name} numberOfLines={narrow ? 2 : 1} maxFontSizeMultiplier={1.2}>
          {model.title}
        </AppText>
        <View style={styles.lineRow}>
          {model.line ? (
            <AppText style={styles.line} maxFontSizeMultiplier={1.2}>
              {model.productLabel ? <AppText style={[styles.line, { color: productColor }]}>{model.productLabel}</AppText> : null}
              {model.productLabel && model.detail ? ` ·\u00a0${model.detail}` : model.productLabel ? '' : model.detail}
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
