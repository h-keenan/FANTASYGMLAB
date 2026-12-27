import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, DeviceEventEmitter, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import DeskHeader from '../components/desk/DeskHeader';
import DeskPanelView from '../components/desk/DeskPanels';
import DeskScaffold from '../components/desk/DeskScaffold';
import { DeskNote, DeskSkeleton, DestinationRowView } from '../components/desk/DeskParts';
import DeskWindow from '../components/desk/DeskWindow';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { deskLeagueRows, deskSummary, isBeginnerMode } from '../lib/desk';
import { deskIsLive, deskPanels, updatedAgo, type DeskPanel } from '../lib/deskPanels';
import { deskTarget, type DeskRouteKind } from '../lib/deskRoutes';
import { setLastLeague } from '../lib/lastLeague';
import { LAST_LEAGUE_CHANGED_EVENT, useLastLeague } from '../lib/useLastLeague';
import { useDesk } from '../lib/useDeskData';
import { spacing } from '../theme';

/** Live refresh, no faster than the server's own hint (30 s or slower). */
const POLL_MS = 30_000;

/**
 * THE DESK: the home of everything, drawn as a live display (twin of web's DeskPage). One panel per league (your score, theirs, one
 * starter on his team's colour), Your players, NFL games; Trades, Waivers and News are panels too once switched on in Desk
 * settings. Every panel opens an existing full page, never a pop-up. Home uses only the glance response, refreshed every 30 s while
 * the Desk is on screen and something is live; otherwise it shows when the data was read. The signed-in app opens here.
 */
export default function DeskScreen() {
  const navigation = useNavigation<any>();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const last = useLastLeague('Desk');
  const [now, setNow] = useState(() => new Date());
  const mode = isBeginnerMode(level) ? 'beginner' : 'advanced';
  const glance = desk.glance;
  const live = deskIsLive(glance);
  const refresh = desk.refresh;

  // Poll only while this screen is focused AND the app is in the foreground AND a game is live.
  useEffect(() => {
    if (!live) return undefined;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (!timer) timer = setInterval(refresh, POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const offFocus = navigation.addListener('focus', start);
    const offBlur = navigation.addListener('blur', stop);
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    if (AppState.currentState === 'active' && navigation.isFocused()) start();
    return () => {
      stop();
      offFocus();
      offBlur();
      sub.remove();
    };
  }, [live, refresh, navigation]);

  useEffect(() => {
    if (live) return undefined;
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, [live]);

  const go = useCallback(
    (panel: DeskPanel) => {
      const kind: DeskRouteKind = panel.target.kind;
      const t = deskTarget(kind, panel.target.leagueId, panel.target.leagueName, panel.target.playerId);
      navigation.navigate(t.name, t.params);
    },
    [navigation],
  );
  const pickLeague = useCallback(async (league: { id: string; name: string }) => {
    await setLastLeague({ leagueId: league.id, leagueName: league.name });
    DeviceEventEmitter.emit(LAST_LEAGUE_CHANGED_EVENT);
  }, []);

  const rows = glance ? deskLeagueRows(glance, { now, beginner: mode === 'beginner' }) : [];
  const leagues = glance ? glance.leagues.map((l) => ({ id: l.league_id, name: l.league_name })) : [];
  const panels = useMemo(() => (glance ? deskPanels(glance, desk.layout, mode, { now }) : []), [glance, desk.layout, mode, now]);
  const updated = !live && glance ? updatedAgo(glance.updated_at, now) : '';

  return (
    <DeskScaffold testID="desk">
      <DeskHeader
        summary={glance && mode === 'advanced' ? deskSummary(rows) : undefined}
        onSettings={() => navigation.navigate('DeskSettings')}
        leagues={leagues}
        currentLeagueId={last?.leagueId}
        onPickLeague={pickLeague}
      />
      {desk.state === 'loading' ? <DeskSkeleton /> : null}
      {desk.state === 'offline' ? <DeskNote testID="desk-offline">You are offline. Your leagues will show here when you are back online.</DeskNote> : null}
      {desk.state === 'no_league' ? (
        <View style={{ gap: 16 }} testID="desk-no-league">
          <DeskNote>Connect a league to see your scores and what to do next. We only read it, we never change your lineup.</DeskNote>
          <DeskWindow>
            <DestinationRowView title="Connect a league" subtitle="Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague" onPress={() => navigation.navigate('Home', { openAddLeague: true })} />
            <DestinationRowView title="Try the sample league" subtitle="Made-up league, no account needed" onPress={() => navigation.navigate('SampleLeague')} />
            <DestinationRowView title="Play a practice season" subtitle="Draft a team and play a full season" onPress={() => navigation.navigate('GmGame')} divider={false} />
          </DeskWindow>
        </View>
      ) : null}
      {desk.state === 'ready' && glance ? (
        <>
          {desk.stale ? <DeskNote testID="desk-stale">Showing what we had last. Scores update when you are back online.</DeskNote> : null}
          <View style={{ gap: spacing.md }} testID="desk-grid">
            {panels.map((p) => (
              <DeskPanelView key={p.id} panel={p} go={go} />
            ))}
          </View>
          {updated ? <DeskNote testID="desk-updated">{updated}</DeskNote> : null}
        </>
      ) : null}
    </DeskScaffold>
  );
}
