import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { getHeaderTitle } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import Animated, { Easing, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import HeaderBackdrop from './HeaderBackdrop';
import LeagueHeaderMenu from './LeagueHeaderMenu';
import { SocialIcon } from './friends/SocialIcon';
import PlaceButton from './PlaceButton';
import PlaceSwitcherSheet from './PlaceSwitcherSheet';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { footerLeagueOf } from '../lib/appFooter';
import { ribbonCollapsed, type HeaderChip, type HeaderChipTone } from '../lib/appHeader';
import { pageScrollYSV } from '../lib/footerScrollUI';
import { haptic } from '../lib/haptic';
import { useHeaderChips } from '../lib/headerChips';
import { isPlaceRootRoute, placeForRoute } from '../lib/placeRoutes.ts';
import { EASE, MOTION_MS } from '../lib/motion';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** One row; the ribbon of quick facts under it when the page has any. */
export const HEADER_ROW_HEIGHT = 48;
export const HEADER_RIBBON_HEIGHT = 38;

/**
 * THE page header of the app, twin of web's ShellHeader: back (only when there is a page under this one), the league (crest, name, your
 * value view: one tap switches league) or the page's title, then search and alerts, on the shared frosted fill. Under it the ribbon of
 * quick facts the page registered (lib/headerChips.ts), which folds away once the page scrolls.
 *
 * It is drawn by the stack navigator for every page (navigation/screenOptions.tsx), so a page only sets its title. The right side is
 * the default below unless a page sets its own `headerRight` (an extra menu row, no actions at all). The
 * header's measured height never changes while scrolling (the ribbon folds inside it), so content never jumps.
 */
/** Immersive pages keep a bare header: no people icon on the paywall, the live draft room, the first-run flow or the sample league. */
const HEADER_WITHOUT_SOCIAL: ReadonlySet<string> = new Set(['Paywall', 'TrialLapsed', 'LiveDraft', 'Onboarding', 'SampleLeague']);

export default function AppHeader({ options, route, navigation }: NativeStackHeaderProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const chips = useHeaderChips(route.key);
  const hasRibbon = chips.length > 0;
  const under = navigation.getState().routes.findIndex((r) => r.key === route.key) > 0;
  const tint = options.headerTintColor ?? colors.textPrimary;
  const title = getHeaderTitle(options, route.name);
  // The header button (lib/headerPlace.ts): a page in a Sim place, or "All your leagues", carries it here. A real league's pages carry it through
  // their own title (components/ScreenHeaderTitle.tsx), except News, which is named by the page itself.
  const place = placeForRoute(route.name, route.params);
  const placeHere = place !== null && (place.kind !== 'league' || route.name === 'News' || route.name === 'Friends');
  const placeRoot = placeHere && isPlaceRootRoute(route.name);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherSeen, setSwitcherSeen] = useState(false);
  const openSwitcher = () => {
    setSwitcherSeen(true);
    setSwitcherOpen(true);
  };

  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const folded = useSharedValue(0);
  const fold = useSharedValue(0);
  useAnimatedReaction(
    () => pageScrollYSV.value,
    (y, prev) => {
      // Only scrolling done on this page counts: `prev === null` is this header mounting, not a scroll.
      if (!focused || prev === null || y === prev) return;
      const next = ribbonCollapsed(y, folded.value === 1) ? 1 : 0;
      if (next === folded.value) return;
      folded.value = next;
      fold.value = withTiming(next, { duration: reduced ? 0 : MOTION_MS.fast, easing: Easing.bezier(...EASE.out) });
    },
    [focused, reduced],
  );
  const ribbonStyle = useAnimatedStyle(() => ({ height: HEADER_RIBBON_HEIGHT * (1 - fold.value), opacity: 1 - fold.value }));
  const spacerStyle = useAnimatedStyle(() => ({ height: HEADER_RIBBON_HEIGHT * fold.value }));

  const left = options.headerLeft ? (
    options.headerLeft({ canGoBack: under, tintColor: tint })
  ) : under ? (
    <HeaderBack tint={tint} onPress={() => navigation.goBack()} />
  ) : null;

  return (
    <View pointerEvents="box-none">
      <View style={{ paddingTop: insets.top }}>
        <HeaderBackdrop />
        <View style={[styles.row, { paddingLeft: Math.max(insets.left, left ? spacing.xs : spacing.lg), paddingRight: Math.max(insets.right, spacing.sm) }]}>
          {left}
          <View style={styles.title}>
            {placeHere && placeRoot ? (
              <PlaceButton place={place} onOpen={openSwitcher} />
            ) : typeof options.headerTitle === 'function' ? (
              options.headerTitle({ children: title, tintColor: tint })
            ) : title ? (
              <AppText style={styles.titleText} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {title}
              </AppText>
            ) : null}
          </View>
          {placeHere && !placeRoot ? <PlaceButton compact place={place} onOpen={openSwitcher} /> : null}
          {HEADER_WITHOUT_SOCIAL.has(route.name) ? null : <SocialIcon place={place} />}
          {options.headerRight ? options.headerRight({ canGoBack: under, tintColor: tint }) : <DefaultHeaderRight params={route.params} />}
        </View>
        {placeHere && switcherSeen ? <PlaceSwitcherSheet open={switcherOpen} onClose={() => setSwitcherOpen(false)} place={place} /> : null}
        {hasRibbon ? (
          <Animated.View style={[styles.ribbon, ribbonStyle]}>
            <Ribbon chips={chips} />
          </Animated.View>
        ) : null}
      </View>
      {hasRibbon ? <Animated.View pointerEvents="none" style={spacerStyle} /> : null}
    </View>
  );
}

/**
 * The right side of a page's header when the page sets none: a page that shows a league (its route has leagueId and leagueName) gets
 * search, the alerts bell and the league's rows in the app menu (Switch league, Value view, Team direction); any other page gets nothing
 * here and sets its own. A new league page is right without listing itself anywhere. A page with an extra menu row sets `headerRight`
 * with LeagueHeaderMenu's `extras` itself, and one that wants no actions (the live draft room) sets `headerRight: () => null`.
 */
function DefaultHeaderRight({ params }: { params: object | undefined }) {
  const league = footerLeagueOf(params);
  return league ? <LeagueHeaderMenu leagueId={league.leagueId} leagueName={league.leagueName} /> : null;
}

/** The header's back button, for a page that has to decide itself where back goes. */
export function HeaderBack({ tint, onPress }: { tint?: string; onPress: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      style={styles.back}
      accessibilityRole="button"
      accessibilityLabel="Back"
      testID="header-back"
      onPress={() => {
        haptic('select');
        onPress();
      }}
    >
      <Icon name="chevron-left" size="lg" color={tint ?? colors.textPrimary} />
    </PressableScale>
  );
}

function Ribbon({ chips }: { chips: HeaderChip[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tones: Record<HeaderChipTone, string> = { accent: colors.accent, success: colors.success, danger: colors.danger, warning: colors.warning, muted: colors.textSecondary };
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.ribbonRow} accessibilityLabel="This page at a glance" testID="header-ribbon">
      {chips.map((chip) => (
        <View key={chip.key} style={styles.chip}>
          <AppText style={[styles.chipText, { color: tones[chip.tone ?? 'muted'] }]} maxFontSizeMultiplier={1.2}>
            {chip.text}
          </AppText>
        </View>
      ))}
    </ScrollView>
  );
}

/** Stable reference for the navigators' `header` option. */
export const renderAppHeader = (props: NativeStackHeaderProps) => <AppHeader {...props} />;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', minHeight: HEADER_ROW_HEIGHT, gap: spacing.xs },
    back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    title: { flex: 1, minWidth: 0, alignItems: 'flex-start', justifyContent: 'center' },
    titleText: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    ribbon: { overflow: 'hidden' },
    ribbonRow: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, height: HEADER_RIBBON_HEIGHT, paddingBottom: spacing.sm },
    chip: { minHeight: 28, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.glassInset },
    chipText: { fontSize: FS.caption, fontWeight: '700' },
  });
}
