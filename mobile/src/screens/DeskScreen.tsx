import React, { useCallback, useMemo, useState } from 'react';
import { DeviceEventEmitter, PixelRatio, useWindowDimensions, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';

import DeskHeader from '../components/desk/DeskHeader';
import DeskPanelCard from '../components/desk/DeskPanelCard';
import DeskPanelSheet from '../components/desk/DeskPanelSheet';
import DeskScaffold from '../components/desk/DeskScaffold';
import { DeskNote, DeskSkeleton, DestinationRowView } from '../components/desk/DeskParts';
import DeskWindow from '../components/desk/DeskWindow';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { deskLeagueRows, deskSummary, isBeginnerMode } from '../lib/desk';
import { deskPanels, type DeskPanel } from '../lib/deskPanels';
import { deskTarget, type DeskRouteKind } from '../lib/deskRoutes';
import { deskGridColumns } from '../lib/deskGrid';
import { setLastLeague } from '../lib/lastLeague';
import { LAST_LEAGUE_CHANGED_EVENT, useLastLeague } from '../lib/useLastLeague';
import { useDesk } from '../lib/useDeskData';
import { spacing } from '../theme';

const GAP = spacing.md;

/**
 * THE DESK: the home of everything (twin of web's DeskPage). A grid of small panels (title, one big fact, one short line);
 * tapping one opens its rows in the shared Sheet. Panels are the person's own (Desk settings); a panel with no real data hides
 * itself. Two columns that fit one screen, one column at 320pt or large text. Home uses only the glance response; nothing else
 * loads until a panel opens. The signed-in app opens here. `route.params.panel` opens a panel (linkable).
 */
export default function DeskScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const last = useLastLeague('Desk');
  const now = useMemo(() => new Date(), []);
  const mode = isBeginnerMode(level) ? 'beginner' : 'advanced';
  const { width, fontScale } = useWindowDimensions();
  const [openId, setOpenId] = useState<string | null>((route?.params?.panel as string | undefined) ?? null);

  const go = useCallback(
    (kind: DeskRouteKind, leagueId: string, leagueName: string, playerId?: string) => {
      const t = deskTarget(kind, leagueId, leagueName, playerId);
      navigation.navigate(t.name, t.params);
    },
    [navigation],
  );
  const pickLeague = useCallback(async (league: { id: string; name: string }) => {
    await setLastLeague({ leagueId: league.id, leagueName: league.name });
    DeviceEventEmitter.emit(LAST_LEAGUE_CHANGED_EVENT);
  }, []);

  const glance = desk.glance;
  const rows = glance ? deskLeagueRows(glance, { now, beginner: mode === 'beginner' }) : [];
  const leagues = glance ? glance.leagues.map((l) => ({ id: l.league_id, name: l.league_name })) : [];
  const panels = useMemo(() => (glance ? deskPanels(glance, desk.layout, mode, { now }) : []), [glance, desk.layout, mode, now]);
  const active = panels.find((p) => p.id === openId) ?? null;
  const columns = deskGridColumns(width, fontScale || PixelRatio.getFontScale());
  const cell = columns === 1 ? '100%' : Math.floor((width - 2 * spacing.lg - GAP) / 2);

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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }} testID="desk-grid">
            {panels.map((p: DeskPanel) => (
              <DeskPanelCard key={p.id} panel={p} width={cell} onOpen={(x) => setOpenId(x.id)} />
            ))}
          </View>
        </>
      ) : null}
      <DeskPanelSheet panel={active} onClose={() => setOpenId(null)} go={go} onRetry={desk.reload} onLearn={() => navigation.navigate('Learn')} />
    </DeskScaffold>
  );
}
