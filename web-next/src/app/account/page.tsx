"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { loadData } from "@/lib/loadState";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";

import { useAuth } from "@/context/AuthContext";
import { api, ApiError, type PushCategories, type PushCategory } from "@/lib/api";
import { AccountContent } from "@/components/AccountContent";
import { LeagueSettingsList, settingsCheckAbsent, useLeagueSettingsCheck } from "@/components/LeagueSettingsList";
import { LANDING_SIGNIN_PATH } from "@/lib/landingEntry";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SettleGate } from "@/components/SettleGate";
import { LeagueTypeControl, useGuillotineState } from "@/components/GuillotineCard";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRouter } from "@/lib/useAppRouter";

/** League settings for the league My Team linked from: what we read or guessed (changeable), then the league-type override beside it. */
function LeagueSettingsSection({ leagueId, leagueName }: { leagueId: string; leagueName: string | null }) {
  const guillotine = useGuillotineState(leagueId);
  const showGuillotine = Boolean(guillotine.data?.ok && guillotine.data.league_type_override !== undefined);
  const read = useLeagueSettingsCheck(leagueId);
  // An older server has no settings check: the place appears only when the league-type override is there, as before.
  if (settingsCheckAbsent(read) && !showGuillotine) return null;
  return (
    <section id="league-settings" className="glass-surface flex flex-col gap-2 p-4" aria-label="League settings" data-testid="league-settings">
      <h2 className="text-sm font-bold">League settings{leagueName ? ` · ${leagueName}` : ""}</h2>
      <LeagueSettingsList leagueId={leagueId} read={read} />
      {showGuillotine ? <LeagueTypeControl leagueId={leagueId} data={guillotine.data} onChanged={guillotine.reload} /> : null}
    </section>
  );
}

/**
 * Account/Settings (coridian_, 2026-10-19) — the single place to see "this
 * is your account": identity (GET /v1/me, already returned everywhere else
 * but never shown as a readable summary), billing (the existing
 * /v1/billing/portal session, same one Premium's "Manage Billing" already
 * opens), Community Trade Feed opt-out + push notification category
 * toggles (both backed by the existing user_settings-keyed endpoints — no
 * new preference invented here), and account actions (sign out, GDPR data
 * export, delete account via the same `delete_user` Supabase RPC mobile's
 * MoreScreen already calls).
 *
 * No `[leagueId]` segment — same single-page shape as Premium/Portfolio,
 * since an account applies across every league, not one.
 */
export default function AccountPage() {
  const router = useRouter();
  const { session, isGuest, loading: authLoading, signOut, deleteAccount } = useAuth();

  // Every part loads and fails on its own, each with its own Try again (lib/loadState.ts): one failed read never takes the page,
  // Sign out or Delete account away. Until auth settles the reads wait (a never-answering promise keeps them "loading").
  const userId = session?.user?.id ?? null;
  const ready = !authLoading && userId !== null;
  const subject = ready ? userId : "waiting";
  const wait = <T,>(read: () => Promise<T>): Promise<T> => (ready ? read() : new Promise<T>(() => {}));
  const meLoad = useRefreshableLoad(() => wait(() => api.getMe()), subject, 0, (err) => toUserErrorMessage(err, "Could not load your account."));
  const communityLoad = useRefreshableLoad(() => wait(() => api.getCommunityPreferences()), subject, 0, "Could not load this setting.");
  const pushLoad = useRefreshableLoad(() => wait(() => api.getPushPreferences()), subject, 0, "Could not load your notification settings.");
  const referralLoad = useRefreshableLoad(() => wait(() => api.getMyReferralCode()), subject, 0, (err) => toUserErrorMessage(err, "Could not load your invite link."));

  // Optimistic overrides on top of what was read; cleared when the read lands again.
  const [communityOverride, setCommunityOverride] = useState<boolean | null>(null);
  const [pushOverride, setPushOverride] = useState<Partial<Record<PushCategory, boolean>>>({});
  // My Team links here with ?league=<id>&name=<name> so the league-type setting stays reachable.
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => "",
  );
  const leagueParams = new URLSearchParams(search);
  const leagueParam = leagueParams.get("league") ? { id: leagueParams.get("league") as string, name: leagueParams.get("name") } : null;

  useEffect(() => {
    if (authLoading) return;
    if (!session) router.replace("/");
  }, [authLoading, session, router]);

  const communityData = loadData(communityLoad.state);
  const pushData = loadData(pushLoad.state);
  // A fresh read replaces the optimistic override in the same render (never an effect, so the old value is never painted once):
  // the read is the server's answer, and the override only bridges the wait for a save.
  const [seenCommunity, setSeenCommunity] = useState(communityData);
  const [seenPush, setSeenPush] = useState(pushData);
  let communityNow = communityOverride;
  let pushNow = pushOverride;
  if (seenCommunity !== communityData) {
    setSeenCommunity(communityData);
    setCommunityOverride(null);
    communityNow = null;
  }
  if (seenPush !== pushData) {
    setSeenPush(pushData);
    setPushOverride({});
    pushNow = {};
  }
  const communityOptedOut = communityNow ?? (communityData ? communityData.opted_out : null);
  const pushCategories: PushCategories | null = pushData ? { ...pushData.categories, ...pushNow } : null;
  const referral = loadData(referralLoad.state);

  // A failed save puts the switch back AND rejects, so the row can say it was set back (never a silent revert).
  const handleToggleCommunityOptOut = useCallback(
    (next: boolean) => {
      setCommunityOverride(next);
      return api.updateCommunityPreferences(next).then(
        () => undefined,
        (err: unknown) => {
          setCommunityOverride(!next);
          throw err;
        },
      );
    },
    [],
  );

  const handleTogglePushCategory = useCallback((category: PushCategory, enabled: boolean) => {
    setPushOverride((current) => ({ ...current, [category]: enabled }));
    return api.updatePushPreference(category, enabled).then(
      () => undefined,
      (err: unknown) => {
        setPushOverride((current) => ({ ...current, [category]: !enabled }));
        throw err;
      },
    );
  }, []);

  const handleOpenBillingPortal = useCallback(async () => {
    const result = await api.openBillingPortal();
    window.location.href = result.portal_url;
  }, []);

  const handleExportData = useCallback(async () => {
    const result = await api.exportMyData();
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fantasydesk-data-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, []);

  const handleDeleteAccount = useCallback(async () => {
    const { error: deleteError } = await deleteAccount();
    // deleteError is already plain words (the billing refusal text, or the sign-in prompt); an ApiError keeps it through toUserErrorMessage.
    if (deleteError) throw new ApiError(400, deleteError);
    router.replace("/");
  }, [deleteAccount, router]);

  const handleSignOut = useCallback(() => {
    void signOut().then(() => router.replace("/"));
  }, [signOut, router]);

  const handleGuestLeave = useCallback(
    (reason: "sign-out" | "existing") => signOut().then(() => router.replace(reason === "existing" ? LANDING_SIGNIN_PATH : "/")),
    [signOut, router],
  );

  if (authLoading || !session) {
    return <LoadingScreen label="account" layout="detail" wide />;
  }

  const meData = loadData(meLoad.state);
  // The page settles together: the four reads the top of the page draws from, plus the username, Social and saved-leagues rows (they report through useSettleSource).
  const reads = [meLoad, communityLoad, pushLoad, referralLoad];
  return (
    <SettleGate ownAnswered={reads.every((read) => read.state.status !== "loading")} skeleton={<LoadingScreen label="account" layout="detail" wide />}>
    <AccountContent
      guest={isGuest}
      onGuestLeave={handleGuestLeave}
      user={meData ? meData.user : null}
      userError={meLoad.state.status === "error" ? meLoad.state.message : null}
      onRetryUser={meLoad.retry}
      communityOptedOut={communityOptedOut}
      communityError={communityLoad.state.status === "error" ? communityLoad.state.message : null}
      onRetryCommunity={communityLoad.retry}
      onToggleCommunityOptOut={handleToggleCommunityOptOut}
      pushCategories={pushCategories}
      pushError={pushLoad.state.status === "error" ? pushLoad.state.message : null}
      onRetryPush={pushLoad.retry}
      onTogglePushCategory={handleTogglePushCategory}
      referral={referral}
      referralError={referralLoad.state.status === "error" ? referralLoad.state.message : null}
      onRetryReferral={referralLoad.retry}
      onOpenBillingPortal={handleOpenBillingPortal}
      onExportData={handleExportData}
      onDeleteAccount={handleDeleteAccount}
      onSignOut={handleSignOut}
      leagueSettings={leagueParam ? <LeagueSettingsSection leagueId={leagueParam.id} leagueName={leagueParam.name} /> : undefined}
    />
    </SettleGate>
  );
}
