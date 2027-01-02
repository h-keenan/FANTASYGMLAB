"use client";

import { sendSignedOutVisitorToSignIn } from "@/lib/landingEntry";
import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import { api, type DraftCenterResponse,
  type DraftPickAsset, type LiveDraftDiscoveryResponse, type PositionNeedGroup } from "@/lib/api";
import { DraftCenterContent, parseDraftCenterTab, type DraftCenterTab } from "@/components/DraftCenterContent";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SettleGate } from "@/components/SettleGate";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { prospectsHref } from "@/lib/retiredRoutes";
import { useRouter } from "@/lib/useAppRouter";

export default function DraftCenterPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);

  // College prospect scouting moved to Players > Prospects (2026-11-16 nav consolidation): old Scouting links follow it.
  // A retired ?tab=prospects link (the Draft tab that was removed) goes the same way.
  const wantsScouting = searchParams.get("tab") === "scouting" || searchParams.get("tab") === "prospects";
  useEffect(() => {
    if (wantsScouting) router.replace(prospectsHref(leagueId, leagueName));
  }, [wantsScouting, leagueId, leagueName, router]);

  useEffect(() => {
    if (!session) return;
    trackFeatureUse("draft_center_opened", { leagueId });
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) sendSignedOutVisitorToSignIn(router);
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection. A retired
  // ?tab=scouting link is only a redirect: it reads nothing.
  if (authLoading || !session || !lensReady || wantsScouting) {
    return <LoadingScreen label="Draft" layout="list" wide />;
  }
  return <DraftCenterLoader leagueId={leagueId} leagueName={leagueName} lens={lens} initialTab={parseDraftCenterTab(searchParams.get("tab"))} onOpenProspects={() => router.push(prospectsHref(leagueId, leagueName))} />;
}

// Keep ?tab= in the address bar so a tab is linkable/refreshable without a navigation.
function syncTabToUrl(tab: DraftCenterTab) {
  const url = new URL(window.location.href);
  if (tab === "overview") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  window.history.replaceState(null, "", url);
}

function DraftCenterLoader({ leagueId, leagueName, lens, initialTab, onOpenProspects }: { leagueId: string; leagueName: string; lens: string; initialTab: DraftCenterTab; onOpenProspects: () => void }) {
  const subject = `${leagueId}|${lens}`;
  const draftCenter = useRefreshableLoad<DraftCenterResponse>((signal) => api.getLeagueDraftCenter(leagueId, lens, signal), subject, 0, "Couldn't load Draft.");
  // Picks and the caller's own roster are additive to the page: neither can blank the posture/insight cards that already
  // loaded. A pick read that is still running or failed is said so on the Picks tab (never "no picks").
  const picks = useRefreshableLoad<DraftPickAsset[]>(async (signal) => (await api.getLeagueDraftPicks(leagueId, lens, signal)).picks, subject, 0, "Couldn't load the pick values.");
  const needs = useRefreshableLoad<PositionNeedGroup[] | null>(async (signal) => (await api.getMyTeamNeeds(leagueId, lens, signal)).position_groups ?? null, subject, 0, "Couldn't load your needs.");
  const roster = useRefreshableLoad<string>(
    async (signal) => {
      const result = await api.getMyRoster(leagueId, signal);
      return result.roster ? String((result.roster as { roster_id?: unknown }).roster_id ?? "") : "";
    },
    leagueId,
    0,
    "Couldn't find your team.",
  );
  // The Sleeper draft discovery decides whether the "Live room" tab exists (a failed read just means no Live room tab).
  const discovery = useRefreshableLoad<LiveDraftDiscoveryResponse>((signal) => api.getLiveDraftDiscovery(leagueId, signal), leagueId, 0, "Couldn't check for a live draft.");

  if (draftCenter.state.status === "loading") return <LoadingScreen label="Draft" layout="list" wide />;
  if (draftCenter.state.status === "error") return <ErrorState message={draftCenter.state.message} onRetry={draftCenter.retry} />;
  const data = draftCenter.state.data;

  // Pro-only except the top-prospects module: the server returns a locked payload (no cards, no posture) for Free callers; the page
  // still opens with that free module (it links to Players > Prospects), and the Pro sections show the standard locked card.
  const proLock = data.is_premium === false ? { upsell: data.upsell ?? null } : null;

  // The posture card, the pick values and the live-room tab all arrive after the page body; the page waits for them (or the short deadline)
  // and shows once, so nothing is slid down by a card that lands late.
  const beside = [picks, needs, roster, discovery];
  return (
    <SettleGate ownAnswered={beside.every((read) => read.state.status !== "loading")} skeleton={<LoadingScreen label="Draft" layout="list" wide />}>
    <DraftCenterContent
      leagueId={leagueId}
      leagueName={leagueName}
      data={data}
      picks={picks.state.status === "ready" ? picks.state.data : null}
      picksFailed={picks.state.status === "error"}
      onRetryPicks={picks.retry}
      rosterFailed={roster.state.status === "error"}
      onRetryRoster={roster.retry}
      myRosterId={roster.state.status === "ready" ? roster.state.data : ""}
      initialTab={initialTab}
      onTabChange={syncTabToUrl}
      needGroups={needs.state.status === "ready" ? needs.state.data : null}
      liveDiscovery={discovery.state.status === "ready" ? discovery.state.data : null}
      liveDiscoveryPending={discovery.state.status === "loading"}
      lens={lens}
      proLock={proLock}
      onOpenProspects={onOpenProspects}
      onRetry={draftCenter.retry}
    />
    </SettleGate>
  );
}
