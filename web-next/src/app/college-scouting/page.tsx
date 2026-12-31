"use client";

import { toUserErrorMessage } from "@/lib/errorMessages";
import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { api, type CollegeProspectsResponse } from "@/lib/api";
import { CollegeScoutingContent } from "@/components/CollegeScoutingContent";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { ErrorState, reloadPage } from "@/components/ErrorState";
import { useDefaultLeague } from "@/lib/useDefaultLeague";
import { LoadingScreen } from "@/components/LoadingScreen";
import { prospectsHref } from "@/lib/retiredRoutes";
import { PROSPECT_PAGE_SIZE } from "@/lib/prospectProfile";
import { useRouter } from "@/lib/useAppRouter";

// Like Portfolio/News/Trade History, College Scouting has no [leagueId]
// segment — the real current page (modules/college_scouting_ui.py) and GET
// /v1/scouting/prospects both read the same shared prospect pool regardless
// of which league is selected (every signed-in user grades the same
// catalog). Mobile's CollegeProspectsScreen.tsx is the same: no leagueId
// param anywhere in the call.
export default function CollegeScoutingPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const defaultLeague = useDefaultLeague();
  const [data, setData] = useState<CollegeProspectsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    // College Scouting now lives in Players > Prospects. With a default league (the only
    // one, or the last opened) go there; otherwise fall through and render the
    // league-independent board right here so no league is ever required.
    if (defaultLeague === null) return;
    if (defaultLeague.only) {
      const { leagueId, leagueName } = defaultLeague.only;
      router.replace(prospectsHref(leagueId, leagueName));
      return;
    }
    let cancelled = false;

    api
      .getCollegeProspects({ sort: "projected", limit: PROSPECT_PAGE_SIZE })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(toUserErrorMessage(err, "Could not load College Scouting."));
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, session, router, defaultLeague]);

  if (authLoading || defaultLeague === null || defaultLeague.only || (!data && !error)) {
    return (
      <LoadingScreen label="College Scouting" layout="list" wide />
    );
  }

  if (error || !data) {
    return (
      <ErrorState message={error || "Could not load College Scouting."} onRetry={reloadPage} />
    );
  }

  // An older server walls the whole list for free accounts; a current one only reports is_premium=false for grading and following.
  if (data.is_premium === false && data.reason === "premium_required" && data.prospects.length === 0) {
    return (
      <PremiumUpsellCard
        kicker="College Scouting"
        upsell={data.upsell ?? null}
        fallbackTitle="Scout the next rookie class"
        fallbackBody="Grading prospects and following them are Pro features. The prospect list, stats and projected scores are free. Go Pro to unlock grading and following."
      />
    );
  }

  return <CollegeScoutingContent data={data} />;
}
