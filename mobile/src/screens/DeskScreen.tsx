import React, { useCallback, useMemo, type ReactNode } from 'react';
import { DeviceEventEmitter, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import BeginnerDesk from '../components/desk/BeginnerDesk';
import DeskHeader from '../components/desk/DeskHeader';
import DeskScaffold from '../components/desk/DeskScaffold';
import {
  ActionRowView,
  DeskNote,
  DeskSection,
  DeskSkeleton,
  DestinationRowView,
  IdeaRowView,
  LeagueRowView,
  PlayerOnRow,
  deskRows,
} from '../components/desk/DeskParts';
import GlassCard from '../components/GlassCard';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import {
  deskActions,
  deskAvailability,
  deskLeagueRows,
  deskNews,
  deskPlayersOn,
  deskSummary,
  deskTradeIdeas,
  deskWaiverTargets,
  isBeginnerMode,
  type DeskIdeaItem,
  type GlanceLike,
} from '../lib/desk';
import { deskTarget, type DeskRouteKind } from '../lib/deskRoutes';
import { visibleSections, type DeskSectionDef } from '../lib/deskSections';
import { requestOrbMenu, requestOrbSearch } from '../lib/orbEvents';
import { setLastLeague } from '../lib/lastLeague';
import { LAST_LEAGUE_CHANGED_EVENT, useLastLeague } from '../lib/useLastLeague';
import { useDesk } from '../lib/useDesk';
import { listRowDivider } from '../lib/uiPrimitives';

/**
 * THE DESK: the home of everything (twin of web's DeskPage). Leagues with scores, what needs attention, players on now, then calm
 * rows. The sections are the person's own (Edit); a section with no data hides itself. The Beginner Desk is a simpler page with
 * the same data. The signed-in app opens here.
 */
export default function DeskScreen() {
  const navigation = useNavigation<any>();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const last = useLastLeague('Desk');
  const now = useMemo(() => new Date(), []);
  const beginner = isBeginnerMode(level);

  const go = useCallback((kind: DeskRouteKind, leagueId: string, leagueName: string, playerId?: string) => {
    const t = deskTarget(kind, leagueId, leagueName, playerId);
    navigation.navigate(t.name, t.params);
  }, [navigation]);
  const pickLeague = useCallback(async (league: { id: string; name: string }) => {
    await setLastLeague({ leagueId: league.id, leagueName: league.name });
    DeviceEventEmitter.emit(LAST_LEAGUE_CHANGED_EVENT);
  }, []);

  const glance = desk.glance;
  const rows = glance ? deskLeagueRows(glance, { now }) : [];
  const leagues = glance ? glance.leagues.map((l) => ({ id: l.league_id, name: l.league_name })) : [];
  const header = (summary: string | undefined, editable: boolean) => (
    <DeskHeader
      summary={summary}
      onEdit={editable ? () => navigation.navigate('DeskEdit') : undefined}
      leagues={leagues}
      currentLeagueId={last?.leagueId}
      onPickLeague={pickLeague}
    />
  );

  if (beginner) return <BeginnerDesk desk={desk} header={header} go={go} />;

  const have = deskAvailability(glance);
  const sections = glance ? visibleSections(desk.layout, have) : [];
  const lists = sections.filter((s) => !s.row);
  const destinations = sections.filter((s) => s.row);

  const body = (def: DeskSectionDef, g: GlanceLike): ReactNode => {
    switch (def.id) {
      case 'league_scores': {
        const r = deskLeagueRows(g, { now });
        return deskRows(r, (row, divider) => (
          <LeagueRowView key={row.leagueId} row={row} divider={divider} onRetry={desk.reload} onOpen={(x) => go('home', x.leagueId, x.name)} />
        ));
      }
      case 'needs_attention':
        return deskRows(deskActions(g), (a, divider) => <ActionRowView key={a.id} item={a} divider={divider} onOpen={(x) => go(x.route, x.leagueId, x.leagueName, x.playerId)} />);
      case 'players_on_now':
        return deskRows(deskPlayersOn(g), (p, divider) => <PlayerOnRow key={p.playerId} player={p} divider={divider} />);
      case 'trade_ideas':
        return deskRows(deskTradeIdeas(g), (i, divider) => <IdeaRowView key={i.id} item={i} divider={divider} onOpen={(x: DeskIdeaItem) => go('trade_hub', x.leagueId, x.leagueName)} />);
      case 'waiver_targets':
        return deskRows(deskWaiverTargets(g), (i, divider) => <IdeaRowView key={i.id} item={i} divider={divider} onOpen={(x) => go('waivers', x.leagueId, x.leagueName, x.playerId)} />);
      case 'news':
        return deskRows(deskNews(g), (i, divider) => <IdeaRowView key={i.id} item={i} divider={divider} onOpen={(x) => go('news', x.leagueId, x.leagueName)} />);
      default:
        return null;
    }
  };

  const rowsFor: { key: string; title: string; subtitle: string; onPress: () => void }[] = [];
  for (const def of destinations) {
    if (def.id === 'practice_season') rowsFor.push({ key: def.id, title: 'Practice season', subtitle: 'Draft a team and play a full season', onPress: () => navigation.navigate('GmGame') });
    if (def.id === 'assistant') rowsFor.push({ key: def.id, title: 'Search FantasyDesk', subtitle: 'Find any page, player or tool', onPress: requestOrbSearch });
    if (def.id === 'connect_league') rowsFor.push({ key: def.id, title: 'Connect a league', subtitle: 'Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague', onPress: () => navigation.navigate('Home', { openAddLeague: true }) });
    if (def.id === 'exposure') rowsFor.push({ key: def.id, title: 'Exposure', subtitle: 'Who you own across every league', onPress: () => navigation.navigate('Home', { focus: 'standing' }) });
  }
  // Always reachable, never switched off: the page menu (the GM orb's list), Manage leagues and News.
  rowsFor.push({ key: 'menu', title: 'Menu', subtitle: 'Every page, in one list', onPress: requestOrbMenu });
  rowsFor.push({ key: 'manage', title: 'Manage leagues', subtitle: 'Add, archive or restore a league and see your standing', onPress: () => navigation.navigate('Home') });
  rowsFor.push({ key: 'news', title: 'News', subtitle: "NFL news and your league's weekly recap", onPress: () => navigation.navigate('News') });

  return (
    <DeskScaffold testID="desk">
      {header(glance ? deskSummary(rows) : undefined, desk.state === 'ready')}
      {desk.state === 'loading' ? <DeskSkeleton /> : null}
      {desk.state === 'offline' ? <DeskNote testID="desk-offline">You are offline. Your leagues will show here when you are back online.</DeskNote> : null}
      {desk.state === 'no_league' ? (
        <View style={{ gap: 16 }} testID="desk-no-league">
          <DeskNote>Connect a league to see your scores and what to do next. We only read it, we never change your lineup.</DeskNote>
          <GlassCard padding="none">
            <DestinationRowView title="Connect a league" subtitle="Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague" onPress={() => navigation.navigate('Home', { openAddLeague: true })} />
            <DestinationRowView title="Try the sample league" subtitle="Made-up league, no account needed" onPress={() => navigation.navigate('SampleLeague')} />
            <DestinationRowView title="Play a practice season" subtitle="Draft a team and play a full season" onPress={() => navigation.navigate('GmGame')} divider={false} />
          </GlassCard>
        </View>
      ) : null}
      {desk.state === 'ready' && glance ? (
        <>
          {desk.stale ? <DeskNote testID="desk-stale">Showing what we had last. Scores update when you are back online.</DeskNote> : null}
          {lists.map((def) => (
            <DeskSection key={def.id} title={def.id === 'league_scores' ? 'Your leagues' : def.title} testID={`desk-section-${def.id}`}>
              {body(def, glance)}
            </DeskSection>
          ))}
          <GlassCard padding="none">
            {rowsFor.map((r, i) => (
              <DestinationRowView key={r.key} title={r.title} subtitle={r.subtitle} onPress={r.onPress} divider={listRowDivider(i, rowsFor.length)} testID={`desk-row-${r.key}`} />
            ))}
          </GlassCard>
        </>
      ) : null}
    </DeskScaffold>
  );
}
