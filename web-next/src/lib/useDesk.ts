"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { readSavedLeagues, savedLeagueColumns } from "@/lib/archivedLeagues";
import { deskScreenState, withSavedLeagues, type DeskScreenState, type GlanceLike } from "@/lib/desk";
import { defaultDeskLayout, needsUpload, newerLayout, normalizeDeskLayout, type DeskLayout } from "@/lib/deskSections";
import { maskSavedLeagueRows } from "@/lib/privacy";
import { PENDING_DESK_LAYOUT_KEY } from "@/lib/onboardingFlow";
import { supabase } from "@/lib/supabase";

const layoutKey = (uid: string) => `fd.desk.layout.v1:${uid}`;
const glanceKey = (uid: string) => `fd.desk.glance.v1:${uid}`;

function read<T>(key: string): T | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the Desk simply is not remembered on this device */
  }
}

export interface DeskData {
  state: DeskScreenState;
  glance: GlanceLike | null;
  layout: DeskLayout;
  /** True while showing the last read because this one failed (offline or the server is down). */
  stale: boolean;
  /** Replace the layout: kept on this device at once (works offline) and saved to the account, newest write wins. */
  saveLayout: (next: DeskLayout | "reset") => void;
  reload: () => void;
  /** Re-read just the glance (no spinner, nothing else): what live polling calls. */
  refresh: () => void;
}

/**
 * Everything the Desk needs: the glance read (with the last good one kept for offline), the saved leagues (so a league the
 * server did not return still has a row, and "no league" is certain), and the saved layout. A new field missing from an
 * older server is fine: the view model degrades to record plus what exists.
 */
/** The league names on this device's last Desk read, for the desktop side menu (no extra request). Empty until the Desk has loaded once. */
export function readCachedDeskLeagues(userId: string): { id: string; name: string }[] {
  const g = read<{ leagues?: { league_id: string; league_name: string }[] }>(`fd.desk.glance.v1:${userId}`);
  return (g?.leagues ?? []).map((l) => ({ id: l.league_id, name: l.league_name }));
}

export function useDesk(): DeskData {
  const { session } = useAuth();
  const uid = session?.user?.id ?? "";
  const [glance, setGlance] = useState<GlanceLike | null>(null);
  const [saved, setSaved] = useState<Array<{ league_id: string; league_name: string | null }> | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [stale, setStale] = useState(false);
  const [layout, setLayout] = useState<DeskLayout>(defaultDeskLayout);
  const [token, setToken] = useState(0);
  const remote = useRef<DeskLayout | null>(null);

  useEffect(() => {
    if (!uid) return;
    const cached = read<{ glance: GlanceLike }>(glanceKey(uid));
    /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage (an external store) on mount */
    if (cached?.glance) setGlance(cached.glance);
    // A Desk set up during onboarding (before the account existed) becomes this account's layout, once, and uploads below.
    const pending = read<DeskLayout>(PENDING_DESK_LAYOUT_KEY);
    if (pending && !read<DeskLayout>(layoutKey(uid))) write(layoutKey(uid), normalizeDeskLayout(pending));
    if (pending) {
      try {
        window.localStorage.removeItem(PENDING_DESK_LAYOUT_KEY);
      } catch {
        /* storage blocked */
      }
    }
    const local = read<DeskLayout>(layoutKey(uid));
    if (local) setLayout(normalizeDeskLayout(local));
    /* eslint-enable react-hooks/set-state-in-effect */
    let cancelled = false;
    const controller = new AbortController();

    readSavedLeagues<{ league_id: string; league_name: string | null }>((withArchivedAt) =>
      Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name", withArchivedAt))),
    ).then(({ data }) => {
      if (!cancelled) setSaved(maskSavedLeagueRows(data ?? []));
    }, () => {
      if (!cancelled) setSaved((prev) => prev ?? []);
    });

    api.getLeaguesGlance(controller.signal).then(
      (result) => {
        if (cancelled) return;
        setGlance(result);
        setOffline(false);
        setStale(false);
        setLoading(false);
        write(glanceKey(uid), { glance: result, at: Date.now() });
      },
      () => {
        if (cancelled) return;
        setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
        setStale(true);
        setLoading(false);
      },
    );

    api.getDevicePreferences().then(
      (prefs) => {
        if (cancelled || !prefs.ok) return;
        remote.current = prefs.desk_layout ? normalizeDeskLayout(prefs.desk_layout) : null;
        const current = read<DeskLayout>(layoutKey(uid));
        const winner = newerLayout(current, remote.current);
        setLayout(winner);
        write(layoutKey(uid), winner);
        // A change made offline goes up once the account can be reached.
        if (needsUpload(current, remote.current)) void api.saveDeskLayout(current as DeskLayout).catch(() => {});
      },
      () => {},
    );
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [uid, token]);

  const saveLayout = useCallback(
    (next: DeskLayout | "reset") => {
      if (!uid) return;
      const now = Date.now();
      const value = next === "reset" ? { ...defaultDeskLayout(), updated_at: now } : { ...next, updated_at: next.updated_at ?? now };
      setLayout(value);
      write(layoutKey(uid), value);
      void (next === "reset" ? api.saveDeskLayout({ reset: true }) : api.saveDeskLayout(value)).catch(() => {
        // Offline or the server is down: the device copy is newer than the account's, so it uploads on the next visit.
      });
    },
    [uid],
  );

  const merged = saved === null ? glance : withSavedLeagues(glance, saved);
  const state = deskScreenState({ glance: merged, loading: loading && !glance, offline, savedLeagueCount: saved === null ? null : saved.length });
  const refresh = useCallback(() => {
    if (!uid) return;
    api.getLeaguesGlance().then(
      (result) => {
        setGlance(result);
        setOffline(false);
        setStale(false);
        write(glanceKey(uid), { glance: result, at: Date.now() });
      },
      () => setStale(true),
    );
  }, [uid]);
  return { state, glance: merged, layout, stale, saveLayout, reload: () => setToken((t) => t + 1), refresh };
}
