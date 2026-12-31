"use client";

import { readSavedLeagues, savedLeagueColumns } from "@/lib/archivedLeagues";
import { useEffect, useState } from "react";

import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { dashboardRedirectTarget, type SavedLeagueRef } from "@/lib/dashboardRedirect";
import { maskSavedLeagueRows } from "@/lib/privacy";
import { supabase } from "@/lib/supabase";
import { useRouter } from "@/lib/useAppRouter";

/** /dashboard with no league id: send the user to their last/primary league's dashboard instead of a 404. */
export default function DashboardIndexPage() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace(dashboardRedirectTarget(false, [], null));
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await readSavedLeagues<SavedLeagueRef>((withArchivedAt) =>
          Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name, is_default", withArchivedAt))),
        );
        if (error) throw error; // a read that failed is not "no leagues": never send someone with leagues to connect one
        const leagues = maskSavedLeagueRows((data ?? []) as SavedLeagueRef[]);
        const last = leagues.length > 1 ? await api.getDevicePreferences().then((p) => p.last_league, () => null) : null;
        if (!cancelled) router.replace(dashboardRedirectTarget(true, leagues, last?.league_id ?? null));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, session, router, attempt]);

  if (failed) {
    return (
      <ErrorState
        message="We couldn't load your leagues."
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <LoadingScreen label="Dashboard" />;
}
