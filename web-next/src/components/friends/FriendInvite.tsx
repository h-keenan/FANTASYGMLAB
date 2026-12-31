"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Input } from "@/components/Input";
import { LeagueCrest } from "@/components/LeagueCrest";
import { SkeletonCard } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { Surface } from "@/components/ui/kit";
import { useAuth } from "@/context/AuthContext";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { readFavoriteTeam } from "@/lib/favoriteTeam";
import {
  JOIN_AGE_NOTE,
  JOIN_SIGN_IN,
  JOIN_TEAM_LABEL,
  NO_MONEY_NOTE,
  PREVIEW_BODY,
  AGE_RECHECK_MESSAGE, friendReasonMessage, friendReasonTitle,
  friendsUnavailable,
  previewLine,
  previewTitle,
  type FriendPreview,
} from "@/lib/friendLeagues";
import { useRouter } from "@/lib/useAppRouter";
import { BirthdayCheck, NoteRow, PracticeNote, failureText, muted } from "./FriendParts";

/**
 * Reasons that mean "this is not a friends league code": the page then shows the ordinary Fantasy Sim lobby, exactly as before.
 * A lost connection is NOT one of them: that shows Try again, so a real invite never turns into the generic lobby.
 */
function notAFriendLeague(p: FriendPreview): boolean {
  return friendsUnavailable(p) || p.reason === "league_not_found";
}

/**
 * The invite link a friend opens (/join/CODE), signed in or not. It asks the logged-out preview route first: a friends league shows
 * the approved invite view; anything else renders `fallback` (the existing Fantasy Sim lobby join), so ordinary lobby codes keep working.
 */
export function FriendInvite({ code, fallback }: { code: string; fallback: ReactNode }) {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const { session, signInAsGuest } = useAuth();
  const [preview, setPreview] = useState<FriendPreview | null>(null);
  const [teamName, setTeamName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needAge, setNeedAge] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .previewFriendLeague(code)
      .then((p) => !cancelled && setPreview(p))
      .catch(() => !cancelled && setPreview({ ok: false, reason: "network" }));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  if (!preview) return <main className="page-shell"><SkeletonCard lines={6} /></main>;
  if (!preview.ok && preview.reason === "network") {
    return (
      <main className="page-shell">
        <EmptyState
          title="We could not reach the server"
          subtitle="Check your connection and try again. Your invite link is still good."
          centered
          actionLabel="Try again"
          onAction={() => {
            setPreview(null);
            setAttempt((n) => n + 1);
          }}
        />
      </main>
    );
  }
  if (notAFriendLeague(preview)) return <>{fallback}</>;
  if (!preview.ok) {
    return (
      <main className="page-shell">
        <EmptyState title={friendReasonTitle(preview.reason)} subtitle={friendReasonMessage(preview.reason)} centered />
      </main>
    );
  }

  // The join request itself (the person has an account by now, and a username when one was asked for).
  const sendJoin = async (passed: boolean): Promise<boolean> => {
    const fav = readFavoriteTeam();
    const res = await api.joinFriendLeague(code, { ...(teamName.trim() ? { team_name: teamName.trim() } : {}), ...(fav ? { fav_team: fav } : {}) });
    if (res.ok || res.reason === "already_joined") {
      router.replace(`/friends/${code}`);
      return true;
    }
    if (res.reason === "age_check_required") {
      if (passed) setError(AGE_RECHECK_MESSAGE);
      else setNeedAge(true);
    }
    else setError(friendReasonMessage(res.reason, res.field));
    return false;
  };

  // Order: the account (a guest one for a signed-out friend), then the username step (once, when usernames are on and none is saved), then the join.
  const join = async (passed = false) => {
    setBusy(true);
    setError(null);
    try {
      if (!session) {
        const guest = await signInAsGuest();
        if (guest.error) {
          setError(guest.error);
          setBusy(false);
          return;
        }
      }
      const gated = await requireUsername(() => sendJoin(passed), "Save and join");
      // Joined: the page changes and the button stays busy until it does. Anything else gives the button back.
      if (gated.ran && gated.value) return;
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  const host = (preview.host_first_name || "A").slice(0, 1).toUpperCase();
  const leagueName = preview.league_name ?? "the league";

  return (
    <main className="page-shell flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 text-center">
        <LeagueCrest leagueId={`${code}-host`} name={host} size={56} />
        <h1 className="text-2xl font-extrabold" data-testid="invite-title">{previewTitle(preview)}</h1>
        <p className="text-sm" style={muted}>{PREVIEW_BODY}</p>
      </div>
      <Surface>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2" aria-hidden="true">
            <LeagueCrest leagueId={`${code}-host`} name={host} size={36} />
            {Array.from({ length: Math.min(3, Math.max(0, (preview.seats_filled ?? 1) - 1)) }, (_, i) => (
              <span key={i} className="inline-flex h-9 w-9 rounded-full" style={{ background: "color-mix(in srgb, var(--color-text-primary) 14%, transparent)", border: "1px solid var(--color-border)" }} />
            ))}
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full" style={{ border: "1px solid var(--color-border)", ...muted }}><Icon name="plus" size="sm" /></span>
          </div>
          <p className="text-sm" style={muted}>{previewLine(preview)}</p>
        </div>
      </Surface>
      {needAge ? (
        <BirthdayCheck
          onPassed={() => {
            setNeedAge(false);
            void join(true);
          }}
          onBlocked={() => {
            setError(friendReasonMessage("age_blocked"));
            setNeedAge(false);
          }}
        />
      ) : (
        <Surface>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            {JOIN_TEAM_LABEL}
            <Input value={teamName} maxLength={30} placeholder="Waffle Kings" autoComplete="off" onChange={(e) => setTeamName(e.target.value)} />
            <span className="text-caption font-normal" style={muted}>{JOIN_AGE_NOTE}</span>
          </label>
        </Surface>
      )}
      <PracticeNote />
      <NoteRow glyph="shield">{NO_MONEY_NOTE}</NoteRow>
      {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
      <Button fullWidth loading={busy} disabled={needAge} onClick={() => void join()}>{`Join ${leagueName}`}</Button>
      {session ? null : (
        <Link href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()} className="min-h-11 content-center text-center text-sm font-semibold" style={{ color: "var(--color-accent)" }}>{JOIN_SIGN_IN}</Link>
      )}
    </main>
  );
}
