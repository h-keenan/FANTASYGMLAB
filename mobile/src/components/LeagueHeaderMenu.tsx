import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';

import HeaderActions from './HeaderActions';
import EvaluationLensHeaderButton, { LENS_LABELS } from './EvaluationLensHeaderButton';
import GmStanceHeaderButton from './GmStanceHeaderButton';
import { LeagueSwitcher } from './LeagueSwitcherHeaderButton';
import { useGmStance } from '../context/GmStanceContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { TEAM_STANCE_OPTIONS } from '../lib/api';
import { headerContextFor, sportHasLens } from '../lib/headerContext.model';
import type { OrbMenuRow } from '../lib/orbEvents';
import { setPageMenuRows } from '../lib/pageMenuRows';

type Panel = 'switch' | 'lens' | 'stance' | null;

export interface LeagueMenuExtra {
  key: string;
  title: string;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  accessibilityLabel?: string;
}

/**
 * The header actions of every league page (search and alerts, components/HeaderActions.tsx), plus this league's own rows for the app's one
 * menu: Switch league, Value view, Team direction with their current values, and the page's extras (Trade History). The bar's More opens
 * the menu with these rows on top while this page is the one on screen. The pickers they open live here.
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
  const { stance, isSet } = useGmStance(leagueId);
  const { lens } = useValuationLens(leagueId);
  const [panel, setPanel] = useState<Panel>(null);

  const hasLens = sportHasLens(headerContextFor(null, sport));
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  const stanceLabel = isSet ? TEAM_STANCE_OPTIONS.find((o) => o.value === stance)?.label ?? 'Balanced' : 'Balanced';
  const close = useCallback(() => setPanel(null), []);

  const rows = (): OrbMenuRow[] => {
    const out: OrbMenuRow[] = [{ key: 'switch', title: 'Switch league or add one', iconName: 'swap-vertical', onPress: () => setPanel('switch') }];
    if (hasLens) out.push({ key: 'lens', title: 'Value view', value: lensLabel, iconName: 'options-outline', onPress: () => setPanel('lens') });
    if (!hideStance) out.push({ key: 'stance', title: 'Team direction', value: stanceLabel, iconName: 'compass-outline', onPress: () => setPanel('stance') });
    for (const extra of extras ?? []) out.push({ key: extra.key, title: extra.title, iconName: extra.iconName, onPress: extra.onPress });
    return out;
  };
  // Registered while this page is on screen; read when the menu opens, so the values shown are the current ones.
  const latest = useRef(rows);
  useEffect(() => {
    latest.current = rows;
  });
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const me = {};
    setPageMenuRows(me, () => latest.current());
    return () => setPageMenuRows(me, null);
  }, [focused]);

  return (
    <>
      <HeaderActions leagueId={leagueId} leagueName={leagueName} />
      <LeagueSwitcher leagueId={leagueId} leagueName={leagueName} controlled={{ open: panel === 'switch', onClose: close }} />
      <EvaluationLensHeaderButton leagueId={leagueId} sport={sport} controlled={{ open: panel === 'lens', onClose: close }} />
      {hideStance ? null : <GmStanceHeaderButton leagueId={leagueId} controlled={{ open: panel === 'stance', onClose: close }} />}
    </>
  );
}
