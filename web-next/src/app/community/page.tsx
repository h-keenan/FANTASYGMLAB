"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import {
  api,
  type CommunityTradesResponse,
  type SharedCommunityTradesResponse,
} from "@/lib/api";
import { reactionFailed, reactOptimistically, reportFailed, sharedReactionEmoji, toggleReactionInList } from "@/lib/communityTrades";
import { CommunityTradesContent } from "@/components/CommunityTradesContent";
import { ErrorState } from "@/components/ErrorState";
import { loadData } from "@/lib/loadState";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { LoadingScreen } from "@/components/LoadingScreen";
import { toUserErrorMessage } from "@/lib/errorMessages";

type CommunityRead = { trades: CommunityTradesResponse; optedOut: boolean };

// Like Trade History/Portfolio, Community has no [leagueId] segment — the
// whole point of this feed (docs/roadmap.md's Social/community layer) is
// trades pulled from OTHER users' leagues, never filtered to one.
export default function CommunityPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const [shared, setShared] = useState<SharedCommunityTradesResponse>({ ok: true, available: false, trades: [] });
  const [sharedReactError, setSharedReactError] = useState(false);
  // Local edits on top of what was read: reactions flip in place, the opt-out switch is optimistic.
  const [edits, setEdits] = useState<{ source: CommunityRead | null; trades: CommunityTradesResponse["trades"] | null; optedOut: boolean | null }>({ source: null, trades: null, optedOut: null });

  useEffect(() => {
    if (authLoading) return;
    if (!session) router.replace("/");
  }, [authLoading, session, router]);

  const ready = !authLoading && Boolean(session);
  // The feed and its opt-out setting are one read with its own Try again (no page reload).
  const feed = useRefreshableLoad<CommunityRead>(
    () =>
      ready
        ? Promise.all([api.getCommunityTrades(), api.getCommunityPreferences()]).then(([trades, preferences]) => ({ trades, optedOut: preferences.opted_out }))
        : new Promise<CommunityRead>(() => {}),
    ready ? "feed" : "waiting",
    0,
    (err) => toUserErrorMessage(err, "Could not load the Community feed."),
  );
  const read = loadData(feed.state);
  // Edits belong to the read they were made on: a fresh read starts clean.
  const mine = edits.source === read ? edits : { source: read, trades: null, optedOut: null };
  const data = read ? { ...read.trades, trades: mine.trades ?? read.trades.trades } : null;
  const optedOut = mine.optedOut ?? read?.optedOut ?? false;

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    // Fail soft: a missing shared-trades table must never break the page.
    api
      .getSharedCommunityTrades()
      .then((result) => {
        if (!cancelled) {
          setShared(result);
          setSharedReactError(false);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ready]);

  // Optimistic: the reaction endpoint returns no fresh counts (see services/mobile_api_service.py's
  // react_to_community_trade). toggleReaction is its own inverse, so a failed request toggles it back
  // (same behavior as the app's CommunityScreen); a duplicate tap while one is in flight is ignored.
  const inFlight = useRef<Set<string>>(new Set());
  const handleReact = useCallback((outcomeId: string, emoji: string, active: boolean) => {
    const key = `${outcomeId}:${emoji}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    const flip = () =>
      setEdits((current) => {
        const base = current.source === read ? current : { source: read, trades: null, optedOut: null };
        const trades = base.trades ?? read?.trades.trades ?? [];
        return { ...base, trades: toggleReactionInList(trades, outcomeId, emoji) };
      });
    flip();
    api
      .reactToCommunityTrade(outcomeId, emoji, active ? "remove" : "add")
      .then((result) => {
        if (reactionFailed(result)) flip();
      })
      .catch(flip)
      .finally(() => inFlight.current.delete(key));
  }, [read]);

  // Shared trades: the same optimistic flip, undone if the request fails, one request per trade and emoji at a time.
  const sharedInFlight = useRef<Set<string>>(new Set());
  const handleReactShared = useCallback(
    (tradeId: string, emoji: string) => {
      setSharedReactError(false);
      void reactOptimistically({
        list: shared.trades,
        id: tradeId,
        emoji,
        inFlight: sharedInFlight.current,
        update: (change) => setShared((cur) => ({ ...cur, trades: change(cur.trades) })),
        send: (action) => api.reactToSharedCommunityTrade(tradeId, emoji, action),
      }).then((outcome) => {
        if (outcome === "undone") setSharedReactError(true);
      });
    },
    [shared.trades],
  );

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

  const handleReportShared = useCallback(
    (id: string) =>
      api
        .reportSharedCommunityTrade(id)
        .then((result) => !reportFailed(result))
        .catch(() => false),
    [],
  );

  const handleToggleOptOut = useCallback((nextOptedOut: boolean) => {
    setEdits((current) => ({ ...(current.source === read ? current : { source: read, trades: null, optedOut: null }), optedOut: nextOptedOut }));
    return api.updateCommunityPreferences(nextOptedOut).catch(() => {
      // Revert on failure so the toggle never silently lies about state.
      setEdits((current) => ({ ...(current.source === read ? current : { source: read, trades: null, optedOut: null }), optedOut: !nextOptedOut }));
    });
  }, [read]);

  const sharedEmoji = sharedReactionEmoji(shared);

  if (authLoading || feed.state.status === "loading") {
    return <LoadingScreen label="Community feed" layout="list" wide />;
  }

  if (feed.state.status === "error" || !data) {
    return (
      <ErrorState message={feed.state.status === "error" ? feed.state.message : "Could not load the Community feed."} onRetry={feed.retry} />
    );
  }

  return (
    <CommunityTradesContent
      trades={data.trades}
      reactionEmoji={data.reaction_emoji}
      optedOut={optedOut}
      onReact={handleReact}
      onToggleOptOut={handleToggleOptOut}
      shared={{
        available: shared.available,
        trades: shared.trades,
        onDelete: handleDeleteShared,
        onReport: handleReportShared,
        reactions: sharedEmoji.length > 0 ? { emoji: sharedEmoji, onReact: handleReactShared } : undefined,
        reactError: sharedReactError,
      }}
    />
  );
}
