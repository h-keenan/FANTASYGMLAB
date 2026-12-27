"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { readSavedLeagues, savedLeagueColumns } from "@/lib/archivedLeagues";
import { pickLeague, type SavedLeagueRef } from "@/lib/dashboardRedirect";
import { readLastLeague } from "@/lib/lastLeagueHint";
import { maskSavedLeagueRows } from "@/lib/privacy";
import { sectionHref } from "@/lib/shellNav";
import { supabase } from "@/lib/supabase";

import "@/components/desk/desk.css";

/**
 * The bottom bar's Team, Trades and Players tabs act on the current league. Opened with no league in the path (from the Desk or
 * More) they come here: the last league this device opened (else the saved default, else the first) is where they go. With no
 * league at all this is the connect state, not an error.
 */
export function LeagueSectionIndex({ segment, title }: { segment: "my-team" | "trade-hub" | "players"; title: string }) {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [none, setNone] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    let cancelled = false;
    const last = readLastLeague(session.user.id);
    if (last) {
      router.replace(sectionHref(segment, { id: last.id, name: last.name }));
      return;
    }
    (async () => {
      try {
        const { data } = await readSavedLeagues<SavedLeagueRef>((withArchivedAt) =>
          Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name, is_default", withArchivedAt))),
        );
        const leagues = maskSavedLeagueRows((data ?? []) as SavedLeagueRef[]);
        if (leagues.length === 0) {
          if (!cancelled) setNone(true);
          return;
        }
        const lastPref = leagues.length > 1 ? await api.getDevicePreferences().then((p) => p.last_league, () => null) : null;
        const pick = pickLeague(leagues, lastPref?.league_id ?? null);
        if (!cancelled && pick) router.replace(sectionHref(segment, { id: pick.league_id, name: pick.league_name || pick.league_id }));
      } catch {
        if (!cancelled) setNone(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, session, router, segment]);

  if (!none) return <LoadingScreen label={title} />;
  return (
    <main className="desk" data-testid="league-section-connect" aria-labelledby="lsi-title">
      <h1 id="lsi-title" className="desk-title">
        {title}
      </h1>
      <p className="desk-note">Connect a league to see this. We only read it, we never change your lineup.</p>
      <div className="desk-list">
        <Link className="desk-row" href="/connect-league">
          <span className="desk-row-main">
            <span className="desk-row-title">Connect a league</span>
          </span>
        </Link>
        <Link className="desk-row" href="/sample-league">
          <span className="desk-row-main">
            <span className="desk-row-title">Try the sample league</span>
          </span>
        </Link>
        <Link className="desk-row" href="/gm-game">
          <span className="desk-row-main">
            <span className="desk-row-title">Play a practice season</span>
          </span>
        </Link>
      </div>
    </main>
  );
}
