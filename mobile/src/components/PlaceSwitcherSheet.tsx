import React, { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { StackActions } from '@react-navigation/routers';

import AppText from './AppText';
import ErrorState from './ErrorState';
import GlassCard from './GlassCard';
import IconCircle from './IconCircle';
import ListRow from './ListRow';
import PlaceCrest from './PlaceCrest';
import SegmentedControl from './SegmentedControl';
import { Sheet } from './Sheet';
import { LENS_LABELS } from './EvaluationLensHeaderButton';
import Icon from './Icon';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { placeButton, type Place } from '../lib/headerPlace.ts';
import { glanceCache } from '../lib/glanceStore';
import { standingsFromGlance } from '../lib/glanceStandings.ts';
import { buildSwitcher, type SavedLeagueLite, type SwitcherRow } from '../lib/placeSwitcher.ts';
import { useSavedLeagues } from '../lib/useSavedLeagues';
import { useSwitcherSources } from '../lib/useSwitcherSources';
import { navigationRef } from '../navigation/navigationRef';
import { goToPlace } from '../navigation/placeNavigation';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * THE switcher: one list, two groups. Real leagues ("All your leagues", then each league) and Fantasy Sim ("Fantasy Sim home", then your Sim
 * leagues and unfinished solo games). A check marks where you are, a dot marks a league that needs you. A sport row sits on top once there is
 * more than one sport. Search shows from 6 leagues; a failed league read says so and offers Try again; "Add a league", the sample league and
 * the value view for a real league end the list. The rules are in lib/placeSwitcher.ts (web twin: components/PlaceSwitcher.tsx).
 *
 * It closes first and the page changes only once the sheet's native dismissal is over (closeOverlaysThen): doing both in the same tick is what
 * froze touches on iOS before. Closing it never changes the page; choosing a place is one navigation, one step back.
 */
export default function PlaceSwitcherSheet({ open, onClose, place }: { open: boolean; onClose: () => void; place: Place }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagues: savedLeagues, failed, refetch } = useSavedLeagues();
  const { sources, reload: reloadSim } = useSwitcherSources(open);
  const leagueId = place.kind === 'league' ? place.leagueId : '';
  const { lens, setLens } = useValuationLens(leagueId);
  const [query, setQuery] = useState('');
  const [sport, setSport] = useState<string | null>(null);
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  const close = () => {
    // Closing clears the search, so the sheet never reopens filtered.
    setQuery('');
    onClose();
  };
  const leaveThen = (task: () => void) => {
    close();
    closeOverlaysThen(task);
  };
  const lite: SavedLeagueLite[] = savedLeagues.map((r) => ({ league_id: r.league_id, league_name: r.league_name }));
  const currentLine = place.kind === 'league' ? placeButton(place, { lensLabel }).line : null;
  // Record and place from the leagues glance already in memory (peek: no read of its own); without it the rows keep their old lines.
  const standings = useMemo(() => standingsFromGlance(glanceCache.peek()?.data), [open]);
  const model = buildSwitcher({ place, leagues: lite, sources, query, sport, currentLine, standings });

  const row = (r: SwitcherRow) => (
    <ListRow
      key={r.key}
      testID="place-row"
      avatar={<PlaceCrest crest={r.crest} name={r.title} />}
      title={r.title}
      subtitle={r.line ?? undefined}
      trailing={r.current ? <Icon name="check" size="md" color={colors.accent} /> : r.dot ? <View testID="place-dot" style={styles.dot} /> : undefined}
      chevron={false}
      accessibilityLabel={`${r.title}${r.line ? `, ${r.line}` : ''}${r.current ? ', you are here' : ''}${r.dot ? ', needs you' : ''}`}
      onPress={() => (r.current ? close() : leaveThen(() => goToPlace(r.place)))}
    />
  );

  return (
    <Sheet open={open} onClose={close} title="Your leagues">
      {model.sports ? <SegmentedControl options={model.sports.map((s) => ({ key: s.id, label: s.label }))} active={model.sports.find((s) => s.active)?.id ?? ''} onChange={(k) => setSport(k)} testID="place-sport-row" /> : null}
      {model.showSearch ? (
        <TextInput style={styles.search} placeholder={`Search ${model.leagueCount} leagues`} placeholderTextColor={colors.textTertiary} value={query} onChangeText={setQuery} accessibilityLabel="Search leagues" autoCorrect={false} />
      ) : null}
      {failed ? (
        <ErrorState
          compact
          title={model.simFailed ? "Your leagues didn't load" : "Your other leagues didn't load"}
          onRetry={() => { void refetch(); if (model.simFailed) reloadSim(); }}
        />
      ) : null}
      <View style={styles.group}>
        <AppText style={styles.groupCaption}>Real leagues</AppText>
        <GlassCard padding="none">{model.real.map(row)}</GlassCard>
      </View>
      {model.sim.length ? (
        <View style={styles.group}>
          <AppText style={styles.groupCaption}>Fantasy Sim</AppText>
          {model.simFailed && !failed ? <ErrorState compact title="Your Fantasy Sim leagues didn't load" onRetry={reloadSim} /> : null}
          <GlassCard padding="none">{model.sim.map(row)}</GlassCard>
        </View>
      ) : null}
      {model.noMatch ? (
        <AppText style={styles.noMatch} accessibilityLiveRegion="polite" announce="Nothing matches your search.">{`Nothing matches “${query.trim()}”.`}</AppText>
      ) : null}
      <View style={styles.group}>
        <GlassCard padding="none">
          <ListRow
            avatar={<IconCircle name="add" color={colors.accentOnTint} size={36} iconSize={18} />}
            title="Add a league"
            accessibilityLabel="Add a league"
            onPress={() => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.popTo('Home', { openAddLeague: true })))}
          />
          <ListRow
            divider={false}
            avatar={<IconCircle name="star-outline" color={colors.textSecondary} size={36} iconSize={18} />}
            title="Try the sample league"
            accessibilityLabel="Try the sample league"
            onPress={() => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.push('SampleLeague')))}
          />
        </GlassCard>
      </View>
      {place.kind === 'league' ? (
        <View style={styles.group}>
          <AppText style={styles.groupCaption}>Value view</AppText>
          <SegmentedControl options={LENS_LABELS.map((o) => ({ key: o.value, label: o.label }))} active={lens} onChange={(k) => setLens(k as typeof lens)} testID="place-lens-row" />
        </View>
      ) : null}
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    group: { marginTop: spacing.sm, gap: spacing.sm },
    groupCaption: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    noMatch: { fontSize: FS.bodySm, color: colors.textSecondary, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    dot: { width: 10, height: 10, borderRadius: radii.pill, backgroundColor: colors.accent },
    search: { minHeight: 44, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput, borderRadius: radii.input, paddingHorizontal: spacing.md, fontSize: FS.bodyLg, color: colors.textPrimary },
  });
}
