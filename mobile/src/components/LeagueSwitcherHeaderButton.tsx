import React, { useEffect, useMemo, useState } from 'react';
import { readSavedLeagues, savedLeagueColumns } from '../lib/archivedLeagues';
import { Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';
import { StackActions } from '@react-navigation/routers';

import { navigationRef, switchLeagueKeepingScreen } from '../navigation/navigationRef';
import { setLastLeague } from '../lib/lastLeague';
import { maskShowcaseFields } from '../lib/showcaseMode';
import { supabase } from '../lib/supabase';
import { filterLeagues, SWITCHER_SEARCH_FROM } from '../lib/appHeader';
import { switcherGroups } from '../lib/switcherGroups';
import LeagueCrest from './LeagueCrest';
import { FriendLeaguesSection } from './friends/FriendLeaguesSection';
import GlassCard from './GlassCard';
import IconCircle from './IconCircle';
import ListRow from './ListRow';
import ErrorState from './ErrorState';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import { useKeyboardHeight } from '../lib/useKeyboardHeight';
import { closeOverlaysThen } from '../lib/afterOverlays';

interface SavedLeagueRow {
  id: string;
  league_id: string;
  league_name: string;
}

/**
 * coridian_: "the league switcher should be built into the header as well" —
 * switching leagues used to require opening GM Orb's full menu just to reach
 * its "Switch League" section at the bottom. Same saved_leagues query and
 * switchToLeague behavior as GmOrb (switchLeagueKeepingScreen: stay on this
 * screen with the new league, like web's swapLeagueIdInPath), just surfaced
 * as its own compact header control so it's reachable without a detour
 * through the orb.
 *
 * The sheet ends with "Add a league" (tap-depth audit #4, web's switcher
 * already has one), which opens Home's existing Add League sheet; a free
 * account at its league cap gets that sheet's existing upgrade lock instead.
 * Because of that row the button now shows from one saved league up (it
 * used to need two); still hidden with zero.
 */
export function LeagueSwitcher({
  leagueId,
  leagueName,
  controlled,
}: {
  leagueId: string;
  leagueName: string;
  /** Opened from LeagueHeaderMenu: no button of its own, and the sheet shows even with no saved leagues (it still offers Add a league). */
  controlled?: { open: boolean; onClose: () => void };
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [openLocal, setOpenLocal] = useState(false);
  const open = controlled ? controlled.open : openLocal;
  const setOpen = (next: boolean) => {
    if (controlled && !next) controlled.onClose();
    else setOpenLocal(next);
  };
  const [savedLeagues, setSavedLeagues] = useState<SavedLeagueRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const keyboardHeight = useKeyboardHeight(open);
  const windowHeight = useWindowDimensions().height;

  useEffect(() => {
    let cancelled = false;
    readSavedLeagues((withArchivedAt) =>
      supabase.from('saved_leagues').select(savedLeagueColumns('id, league_id, league_name', withArchivedAt)),
    ).then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setFailed(true);
          return;
        }
        setFailed(false);
        if (data) setSavedLeagues(maskShowcaseFields(data as SavedLeagueRow[]));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (!controlled && savedLeagues.length < 1 && !failed) return null;
  // UI pass 7 (web twin: LeagueSwitcherSheet): the current league first, search from 6 leagues, names wrap (never ellipsized).
  const shownLeagues = filterLeagues(savedLeagues, query, leagueId);

  // Close the switcher, then change the page only once its native dismissal is over (closeOverlaysThen): doing both in the same tick is what
  // froze touches on iOS before. lib/afterOverlays.ts navigates anyway if the dismissal never reports.
  const leaveThen = (task: () => void) => {
    setOpen(false);
    closeOverlaysThen(task);
  };
  const switchToLeague = (row: SavedLeagueRow) => {
    const target = { leagueId: row.league_id, leagueName: row.league_name || 'League' };
    void setLastLeague(target);
    leaveThen(() => switchLeagueKeepingScreen(target, leagueId));
  };

  return (
    <>
      {controlled ? null : (
        <PressableScale style={styles.button} onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Switch league">
          <Ionicons name="swap-vertical" size={18} color={colors.textPrimary} />
        </PressableScale>
      )}
      <SheetModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={[styles.backdrop, { paddingBottom: keyboardHeight }]} onPress={() => setOpen(false)}>
          <SwipeDismissCard style={[styles.sheet, keyboardHeight > 0 && { maxHeight: windowHeight - keyboardHeight - 96 }]} onDismiss={() => setOpen(false)}>
            <AppText style={styles.title}>Your leagues</AppText>
            {savedLeagues.length >= SWITCHER_SEARCH_FROM ? (
              <TextInput
                style={styles.search}
                placeholder={`Search ${savedLeagues.length} leagues`}
                placeholderTextColor={colors.textTertiary}
                value={query}
                onChangeText={setQuery}
                accessibilityLabel="Search leagues"
                autoCorrect={false}
              />
            ) : null}
            {failed ? (
              <ErrorState compact title="Your other leagues didn't load" onRetry={() => setAttempt((n) => n + 1)} />
            ) : null}
            <SheetScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              <GlassCard padding="none">
                {shownLeagues.map((row) => {
                  const active = row.league_id === leagueId;
                  return (
                    <ListRow
                      key={row.id}
                      avatar={<LeagueCrest leagueId={row.league_id} name={row.league_name} size={36} />}
                      title={row.league_name || row.league_id}
                      subtitle={active ? 'Current league' : undefined}
                      trailing={active ? <Icon name="check" size="md" color={colors.accent} /> : undefined}
                      chevron={false}
                      onPress={() => switchToLeague(row)}
                    />
                  );
                })}
                <ListRow
                  avatar={<IconCircle name="add" color={colors.accentOnTint} size={36} iconSize={18} />}
                  title="Add a league"
                  accessibilityLabel="Add a league"
                  onPress={() =>
                    leaveThen(() => {
                      if (navigationRef.isReady()) navigationRef.dispatch(StackActions.popTo('Home', { openAddLeague: true }));
                    })
                  }
                />
                <ListRow
                  avatar={<IconCircle name="star-outline" color={colors.textSecondary} size={36} iconSize={18} />}
                  title="Try the sample league"
                  accessibilityLabel="Try the sample league"
                  onPress={() => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.push('SampleLeague')))}
                />
              </GlassCard>
              {/* Group 2 (lib/switcherGroups.ts): the games. Sports join the list the same way. */}
              {switcherGroups().filter((g) => g.key === 'games').map((g) => (
                <View key={g.key} style={styles.group}>
                  <AppText style={styles.groupCaption}>{g.caption}</AppText>
                  <GlassCard padding="none">
                    <ListRow
                      divider={false}
                      avatar={<IconCircle name="game-controller-outline" color={colors.accentOnTint} size={36} iconSize={18} />}
                      title="Fantasy Sim"
                      subtitle="Play a season against the computer"
                      accessibilityLabel="Fantasy Sim games"
                      onPress={() => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.push('GmGame')))}
                    />
                  </GlassCard>
                </View>
              ))}
              <FriendLeaguesSection
                onOpen={(code) => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.push('FriendLeagueHome', { code })))}
              />
            </SheetScrollView>
          </SwipeDismissCard>
        </Pressable>
      </SheetModal>
    </>
  );
}

/** The league switcher (hidden with no saved leagues). */
export default function LeagueSwitcherHeaderButton(props: { leagueId: string; leagueName: string }) {
  return (
    <>
      <LeagueSwitcher {...props} />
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
      width: 40,
      height: 40,
    },
    backdrop: {
      flex: 1,
      backgroundColor: scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.backgroundElevated,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      maxHeight: '60%',
    },
    title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
    list: { flexGrow: 0 },
    group: { marginTop: spacing.lg, gap: spacing.sm },
    groupCaption: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    search: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: FS.bodyLg, color: colors.textPrimary, marginBottom: spacing.sm },
  });
}
