"use client";

import { createElement, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Toast } from "@/components/ui/Toast";
import { ToastSlot } from "@/components/ui/UndoToast";
import { api } from "@/lib/api";
import { useLatestGate } from "@/lib/useLatestGate";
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
} from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";

const OFFLINE = "Could not reach the league. Try again.";

export type LeagueLoad<T> = {
  data: T | null;
  /** loading: nothing yet. ready: data on screen. error: nothing on screen and the read failed. off: the feature is switched off, say nothing. */
  state: "loading" | "ready" | "error" | "off";
  error: string;
  /** A read that failed while data stays on screen. */
  refreshFailed: boolean;
  /** Still on the first read, and this feature has never answered here: an entry card shows nothing yet, because it may be switched off. */
  quiet: boolean;
  reload: () => void;
};

/** The reads that have answered since the app opened (switched off does not count), so an entry card only holds a loading place for a feature that is there. */
const answered = new Set<string>();

/**
 * One league read with the rules every league page shares: the latest answer wins (an older reply that lands late is ignored),
 * it reads again when the tab comes back and shortly after game time (`dueOf` names the next game time), a failed re-read keeps what
 * is on screen, and a 404 (feature off) or missing tables stop everything: nothing is read again and nothing is shown.
 */
export function useLeagueLoad<T extends { ok?: boolean; reason?: string }>(
  load: () => Promise<T>,
  dueOf: (data: T) => string | null | undefined,
  failure: string,
  key: string,
): LeagueLoad<T> {
  const gate = useLatestGate();
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<LeagueLoad<T>["state"]>("loading");
  const [error, setError] = useState("");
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
          answered.delete(key);
          setState("off");
          return;
        }
        dataRef.current = res;
        setData(res);
        setRefreshFailed(false);
        answered.add(key);
        setState("ready");
        setTick((n) => n + 1);
      })
      .catch((e) => {
        if (!current()) return;
        if (isLeaguesOff(e)) {
          offRef.current = true;
          answered.delete(key);
          setState("off");
        } else if (dataRef.current) setRefreshFailed(true);
        else {
          setError(simErrorText(e, failure));
          answered.add(key);
          setState("error");
        }
      });
  }, [gate, failure, key]);

  useEffect(() => {
    offRef.current = false;
    dataRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new league starts from loading
    setState("loading");
    setData(null);
    run();
  }, [key, run]);

  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [run]);

  const due = data ? dueOf(data) : null;
  useEffect(() => {
    const wait = refreshDelay(due, Date.now());
    if (wait === null || offRef.current) return undefined;
    const id = window.setTimeout(run, wait);
    return () => window.clearTimeout(id);
  }, [due, tick, run]);

  const reload = useCallback(() => {
    if (state === "error") setState("loading");
    setRefreshFailed(false);
    run();
  }, [run, state]);

  return { data, state, error, refreshFailed, quiet: state === "loading" && !answered.has(key), reload };
}

/** The clock for countdowns: re-renders every `ms` while the page is mounted. */
export function useNow(ms = 15000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Sends member commands. One command at a time (a second tap while one is out does nothing), and the same tap retried after a
 * network failure reuses its `command_id`, so the server runs it once. Returns null when it ignored a tap.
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
        if (out.kind !== "retry") ids.settle(intent);
        return out;
      } catch (e) {
        const out = commandErrorOutcome(e, OFFLINE);
        if (out.kind !== "retry") ids.settle(intent);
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

/** A short notice in the shared toast slot: `say(text, tone)` shows it for a few seconds; render `node` once on the page. */
export function useLeagueToast(): { node: ReactNode; say: (text: string, tone?: "info" | "success" | "error") => void } {
  const [note, setNote] = useState<{ text: string; tone: "info" | "success" | "error" } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = useCallback((text: string, tone: "info" | "success" | "error" = "info") => {
    clearTimeout(timer.current);
    setNote({ text, tone });
    timer.current = setTimeout(() => setNote(null), tone === "error" ? 6000 : 3500);
  }, []);
  const node = createElement(ToastSlot, { show: note !== null }, note ? createElement(Toast, { message: note.text, tone: note.tone }) : null);
  return { node, say };
}
