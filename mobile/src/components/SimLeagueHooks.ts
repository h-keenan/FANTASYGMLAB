import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { api } from '../lib/api';
import { simErrorText } from '../lib/simErrorText';
import { useLatestGate } from '../lib/useLatestGate';
import {
  commandBody,
  commandErrorOutcome,
  commandIntent,
  commandOutcome,
  createCommandIds,
  isLeaguesOff,
  leaguesUnavailable,
  refreshDelay,
  type CommandOutcome,
  type LeagueCommand,
} from '../lib/simLeagues';

const OFFLINE = 'Could not reach the league. Try again.';

export type LeagueLoad<T> = {
  data: T | null;
  /** loading: nothing yet. ready: data on screen. error: nothing on screen and the read failed. off: the feature is switched off, say nothing. */
  state: 'loading' | 'ready' | 'error' | 'off';
  error: string;
  /** A read that failed while data stays on screen. */
  refreshFailed: boolean;
  reload: () => void;
};

/**
 * One league read with the rules every league page shares (web twin: components/SimLeagueHooks.ts): the latest answer wins, it reads
 * again when the screen comes back into focus or the app returns to the front and shortly after game time (`dueOf` names the next
 * game time), a failed re-read keeps what is on screen, and a 404 (feature off) or missing tables stop everything.
 */
export function useLeagueLoad<T extends { ok?: boolean; reason?: string }>(
  load: () => Promise<T>,
  dueOf: (data: T) => string | null | undefined,
  failure: string,
  key: string,
): LeagueLoad<T> {
  const gate = useLatestGate();
  const focused = useIsFocused();
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<LeagueLoad<T>['state']>('loading');
  const [error, setError] = useState('');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const offRef = useRef(false);
  const dataRef = useRef<T | null>(null);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const run = useCallback(() => {
    if (offRef.current) return;
    const current = gate.begin();
    loadRef
      .current()
      .then((res) => {
        if (!current()) return;
        if (leaguesUnavailable(res)) {
          offRef.current = true;
          setState('off');
          return;
        }
        dataRef.current = res;
        setData(res);
        setRefreshFailed(false);
        setState('ready');
        setTick((n) => n + 1);
      })
      .catch((e) => {
        if (!current()) return;
        if (isLeaguesOff(e)) {
          offRef.current = true;
          setState('off');
        } else if (dataRef.current) setRefreshFailed(true);
        else {
          setError(simErrorText(e, failure));
          setState('error');
        }
      });
  }, [gate, failure]);

  // First read for this league, and again every time the screen is focused (back from the lineup, a sheet, another tab).
  useEffect(() => {
    if (!focused) return;
    run();
  }, [key, focused, run]);

  useEffect(() => {
    if (!focused) return undefined;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') run();
    });
    return () => sub.remove();
  }, [focused, run]);

  const due = data ? dueOf(data) : null;
  useEffect(() => {
    if (!focused) return undefined;
    const wait = refreshDelay(due, Date.now());
    if (wait === null || offRef.current) return undefined;
    const id = setTimeout(run, wait);
    return () => clearTimeout(id);
  }, [due, tick, focused, run]);

  const reload = useCallback(() => {
    if (state === 'error') setState('loading');
    setRefreshFailed(false);
    run();
  }, [run, state]);

  return { data, state, error, refreshFailed, reload };
}

/** The clock for countdowns: re-renders every `ms` while the page is mounted. */
export function useNow(ms = 15000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Sends member commands. One at a time (a second tap while one is out does nothing); the same tap retried after a network failure
 * reuses its `command_id`, so the server runs it once. Returns null when it ignored a tap.
 */
export function useLeagueCommand(leagueId: string) {
  const [ids] = useState(() => createCommandIds());
  const flying = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (cmd: LeagueCommand, week: number): Promise<CommandOutcome | null> => {
      if (flying.current) return null;
      flying.current = true;
      setBusy(true);
      const intent = commandIntent(cmd);
      try {
        const out = commandOutcome(await api.sendLeagueCommand(leagueId, commandBody(cmd, week, ids.idFor(intent))));
        if (out.kind !== 'retry') ids.settle(intent);
        return out;
      } catch (e) {
        const out = commandErrorOutcome(e, OFFLINE);
        if (out.kind !== 'retry') ids.settle(intent);
        return out;
      } finally {
        flying.current = false;
        setBusy(false);
      }
    },
    [leagueId, ids],
  );
  return { run, busy };
}
