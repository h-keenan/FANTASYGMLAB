"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import {
  api,
  type CommunityTradesResponse,
  type SharedCommunityTradesResponse,
} from "@/lib/api";
import { reactionFailed, toggleReactionInList } from "@/lib/communityTrades";
import { CommunityTradesContent } from "@/components/CommunityTradesContent";
import { ErrorState, reloadPage } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";

// Like Trade History/Portfolio, Community has no [leagueId] segment — the
// whole point of this feed (docs/roadmap.md's Social/community layer) is
// trades pulled from OTHER users' leagues, never filtered to one.
export default function CommunityPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const [data, setData] = useState<CommunityTradesResponse | null>(null);
  const [optedOut, setOptedOut] = useState(false);
  const [shared, setShared] = useState<SharedCommunityTradesResponse>({ ok: true, available: false, trades: [] });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    let cancelled = false;

    // Fail soft: a missing shared-trades table must never break the page.
    api
      .getSharedCommunityTrades()
      .then((result) => {
        if (!cancelled) setShared(result);
      })
      .catch(() => {});

    Promise.all([api.getCommunityTrades(), api.getCommunityPreferences()])
      .then(([tradesResult, preferencesResult]) => {
        if (cancelled) return;
        setData(tradesResult);
        setOptedOut(preferencesResult.opted_out);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the Community feed.");
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, session, router]);

  // Optimistic: the reaction endpoint returns no fresh counts (see services/mobile_api_service.py's
  // react_to_community_trade). toggleReaction is its own inverse, so a failed request toggles it back
  // (same behavior as the app's CommunityScreen); a duplicate tap while one is in flight is ignored.
  const inFlight = useRef<Set<string>>(new Set());
  const handleReact = useCallback((outcomeId: string, emoji: string, active: boolean) => {
    const key = `${outcomeId}:${emoji}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    const flip = () => setData((current) => (current ? { ...current, trades: toggleReactionInList(current.trades, outcomeId, emoji) } : current));
    flip();
    api
      .reactToCommunityTrade(outcomeId, emoji, active ? "remove" : "add")
      .then((result) => {
        if (reactionFailed(result)) flip();
      })
      .catch(flip)
      .finally(() => inFlight.current.delete(key));
  }, []);

  const handleDeleteShared = useCallback(async (id: string) => {
    // Remove from the list only once the server confirms, so a failed delete
    // surfaces as an error on the card instead of a trade that silently reappears.
    try {
      const result = await api.deleteSharedCommunityTrade(id);
      if (!result?.ok) return false;
    } catch {
      return false;
    }
    setShared((current) => ({ ...current, trades: current.trades.filter((trade) => trade.id !== id) }));
    return true;
  }, []);

  const handleReportShared = useCallback((id: string) => api.reportSharedCommunityTrade(id).catch(() => {}), []);

  const handleToggleOptOut = useCallback((nextOptedOut: boolean) => {
    setOptedOut(nextOptedOut);
    return api.updateCommunityPreferences(nextOptedOut).catch(() => {
      // Revert on failure so the toggle never silently lies about state.
      setOptedOut(!nextOptedOut);
    });
  }, []);

  if (authLoading || (!data && !error)) {
    return <LoadingScreen label="Community feed" layout="list" />;
  }

  if (error || !data) {
    return (
      <ErrorState message={error || "Could not load the Community feed."} onRetry={reloadPage} />
    );
  }

  return (
    <CommunityTradesContent
      trades={data.trades}
      reactionEmoji={data.reaction_emoji}
      optedOut={optedOut}
      onReact={handleReact}
      onToggleOptOut={handleToggleOptOut}
      shared={{ available: shared.available, trades: shared.trades, onDelete: handleDeleteShared, onReport: handleReportShared }}
    />
  );
}
