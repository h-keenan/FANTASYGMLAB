"use client";

import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { api, type TradeOutcomeHistoryResponse } from "@/lib/api";
import { TradeHistoryContent } from "@/components/TradeHistoryContent";
import { ErrorState, reloadPage } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { onTradeOutcomeAnswered } from "@/lib/tradeOutcomeEvents";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRouter } from "@/lib/useAppRouter";

// Like Portfolio, Trade History has no [leagueId] segment — the real
// current page (modules/trade_outcomes_page.py) and GET
// /v1/trade-outcomes/history both read every one of the signed-in user's
// confirmed trades across every league, never filtered to one. Mobile's
// TradeHistoryScreen.tsx (More -> Your Team) is the same: no leagueId param
// anywhere in the call.
const TRADE_HISTORY_UNREAD = "Couldn't read your trade history.";

export default function TradeHistoryPage() {
  const router = useRouter();
  // League context (?league=&name=) read once on the client: useSearchParams would force a Suspense boundary around
  // the page. The first render shows only the loading screen, so there is no visible mismatch.
  const [league] = useState(() => {
    if (typeof window === "undefined") return { id: null as string | null, name: undefined as string | undefined };
    const params = new URLSearchParams(window.location.search);
    return { id: params.get("league"), name: params.get("name") ?? undefined };
  });
  const { session, loading: authLoading } = useAuth();

  const [data, setData] = useState<TradeOutcomeHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  // "Show more": the next page of older trades, added under the ones already on screen.
  const showMore = () => {
    if (!data || data.next_offset == null) return;
    setMoreBusy(true);
    setMoreFailed(false);
    api
      .getTradeOutcomeHistory(data.next_offset)
      .then((result) => {
        if (result.could_not_read) {
          setMoreFailed(true);
          return;
        }
        setData((cur) =>
          cur
            ? { ...result, outcomes: [...cur.outcomes, ...result.outcomes.filter((o) => !cur.outcomes.some((c) => c.id === o.id))] }
            : result,
        );
      })
      .catch(() => setMoreFailed(true))
      .finally(() => setMoreBusy(false));
  };

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    let cancelled = false;

    api
      .getTradeOutcomeHistory()
      .then((result) => {
        if (cancelled) return;
        // The server says so when it could not read the table: an empty list then is not "no trades yet".
        if (result.could_not_read) {
          setError(TRADE_HISTORY_UNREAD);
          return;
        }
        setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(toUserErrorMessage(err, "Could not load Trade History."));
      });

    // Re-fetch quietly when the "Did this trade happen?" prompt records an
    // answer while this page is open, so the new row shows without a
    // reload. A failed refresh keeps the list already on screen.
    const unsubscribe = onTradeOutcomeAnswered(() => {
      api
        .getTradeOutcomeHistory()
        .then((result) => {
          if (!cancelled && !result.could_not_read) setData(result);
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authLoading, session, router]);

  if (authLoading || (!data && !error)) {
    return (
      <LoadingScreen label="Trade History" layout="cards" family="trades" wide />
    );
  }

  if (error || !data) {
    return (
      <ErrorState message={error || "Could not load Trade History."} onRetry={reloadPage} />
    );
  }

  return (
    <TradeHistoryContent
      data={data}
      leagueId={league.id}
      leagueName={league.name}
      onShowMore={data.has_more ? showMore : undefined}
      moreBusy={moreBusy}
      moreFailed={moreFailed}
    />
  );
}
