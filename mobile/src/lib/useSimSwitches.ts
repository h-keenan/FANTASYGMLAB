import { useQuery } from '@tanstack/react-query';

import { api } from './api';
import { SIM_SWITCHES_NONE, type Place, type SimSwitches } from './headerPlace.ts';
import { readChatSwitch, readSimSwitches } from './simSwitches.ts';

/**
 * Which switchable Sim pages are on, for the app's menu sheet (the same rows web's side menu and phone sheet list: lib/headerPlace.ts placeMenuGroup).
 * Read through the same calls the pages use (lib/simSwitches.ts) and kept a minute; a switch that has not answered is off, so no row flashes in
 * and out. Nothing is asked outside a Sim place, or while the sheet is closed.
 */
export function useSimSwitches(place: Place | null, enabled: boolean): SimSwitches {
  const inSim = place?.kind === 'simHome' || place?.kind === 'solo' || place?.kind === 'simLeague';
  const account = useQuery({
    queryKey: ['simSwitches', 'account'],
    queryFn: () => readSimSwitches({ daily: () => api.getDaily(), gauntlet: () => api.getGauntlet() }),
    enabled: enabled && inSim,
    staleTime: 60_000,
  });
  const leagueId = place?.kind === 'simLeague' ? place.id : null;
  const chat = useQuery({
    queryKey: ['simSwitches', 'chat', leagueId],
    queryFn: () => readChatSwitch(() => api.getLeagueHome(leagueId as string)),
    enabled: enabled && Boolean(leagueId),
    staleTime: 60_000,
  });
  if (!inSim) return SIM_SWITCHES_NONE;
  return { daily: account.data?.daily === true, gauntlet: account.data?.gauntlet === true, chat: chat.data === true };
}
