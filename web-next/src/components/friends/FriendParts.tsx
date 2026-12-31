"use client";

import { simErrorText } from "@/lib/simErrorText";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Input } from "@/components/Input";
import { LeagueCrest } from "@/components/LeagueCrest";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import type { FriendGlyphName } from "@/lib/friendGlyphs";
import { FriendGlyph } from "./FriendGlyph";
import {
  BIRTHDAY_BODY,
  BIRTHDAY_CTA,
  BIRTHDAY_TITLE,
  PRACTICE_NOTE_BODY,
  PRACTICE_NOTE_TITLE,
  ageCheckBody,
  birthdayError,
  friendReasonMessage,
  type FriendEnvelope,
  type FriendMember,
  type FriendUpsell,
} from "@/lib/friendLeagues";
import { useRouter } from "@/lib/useAppRouter";

export const muted = { color: "var(--color-text-secondary)" } as const;

export function failureText(error: unknown): string {
  return simErrorText(error, "Could not reach FantasyDesk. Try again.");
}

function InfoGlyph() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" strokeLinecap="round" style={{ flex: "none" }}>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5M10 6.2v.1" />
    </svg>
  );
}

/** The honest-story card: practice scores are made up and real games start in 2027. Shown wherever practice shows up. */
export function PracticeNote() {
  return (
    <Surface testId="practice-note">
      <div className="flex gap-3">
        <InfoGlyph />
        <p className="text-sm" style={muted}>
          <strong style={{ color: "var(--color-text-primary)" }}>{PRACTICE_NOTE_TITLE}</strong> {PRACTICE_NOTE_BODY}
        </p>
      </div>
    </Surface>
  );
}

export function NoteRow({ children, glyph }: { children: ReactNode; glyph?: FriendGlyphName }) {
  return (
    <Surface>
      <div className="flex gap-3">
        {glyph ? <span style={{ color: "var(--color-accent)", flex: "none" }}><FriendGlyph name={glyph} size={20} /></span> : <InfoGlyph />}
        <p className="text-sm" style={muted}>{children}</p>
      </div>
    </Surface>
  );
}

/** The existing upsell card, used when the server refuses a creator (premium_required, lobby_limit_reached). Nothing about plans is decided here. */
export function FriendUpsell({ reason, upsell }: { reason: string; upsell?: FriendUpsell | null }) {
  const message = friendReasonMessage(reason);
  return <PremiumUpsellCard bare kicker="Friends league" upsell={upsell ?? null} fallbackTitle="Making a league needs Pro" fallbackBody={message} />;
}

/** A person: team-name crest, name, a line under it, and whatever the row's menu or tick is. */
export function MemberAvatar({ member, size = 40 }: { member: Pick<FriendMember, "team_name" | "seat">; size?: number }) {
  return <LeagueCrest leagueId={`${member.seat}-${member.team_name}`} name={member.team_name} size={size} />;
}

/**
 * Birth month and year, once, before making or joining a league. Only the two numbers go to the server, which keeps just
 * "13 or older" or not. They live in this component's state and are never written to the device.
 */
export function BirthdayCheck({ onPassed, onBlocked }: { onPassed: () => void; onBlocked?: () => void }) {
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const problem = birthdayError(month, year);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const res = await api.postAgeCheck(ageCheckBody(month, year));
      setMonth("");
      setYear("");
      if (res.ok && res.age === "13_plus") onPassed();
      else if (res.age === "under_13" || res.reason === "age_blocked") {
        setError(friendReasonMessage("age_blocked"));
        onBlocked?.();
      } else setError(friendReasonMessage(res.reason));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  return (
    <Surface testId="birthday-check">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 className="text-base font-bold">{BIRTHDAY_TITLE}</h2>
        <p className="text-sm" style={muted}>{BIRTHDAY_BODY}</p>
        <div className="flex gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">
            Birth month
            <Input className="min-w-0 w-full" value={month} inputMode="numeric" maxLength={2} autoComplete="off" placeholder="MM" onChange={(e) => setMonth(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">
            Birth year
            <Input className="min-w-0 w-full" value={year} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="YYYY" onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
          </label>
        </div>
        {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        <Button type="submit" fullWidth loading={busy}>{BIRTHDAY_CTA}</Button>
      </form>
    </Surface>
  );
}

export function envelopeError(res: FriendEnvelope): string {
  return friendReasonMessage(res.reason, res.field);
}

/** Why a league page has nothing to show. Each one says what happened and offers the next step (never a dead end). */
export type FriendGoneReason = "league_not_found" | "not_member" | "friend_leagues_unavailable";

export function FriendLeagueGone({ code, reason }: { code: string; reason: FriendGoneReason }) {
  const router = useRouter();
  const notMember = reason === "not_member";
  return (
    <main className="page-shell page-shell-desk">
      <EmptyState
        title={notMember ? "You are not in this league" : reason === "league_not_found" ? "League not found" : "Friends leagues are not here yet"}
        subtitle={
          reason === "league_not_found"
            ? "This league is gone. The commissioner may have closed it, or the code may be wrong."
            : friendReasonMessage(reason)
        }
        centered
        actionLabel={notMember ? "Open the invite" : "Back to my leagues"}
        onAction={() => router.push(notMember ? `/join/${encodeURIComponent(code)}` : "/leagues")}
      />
    </main>
  );
}

export function goneReason(reason: string | undefined): FriendGoneReason {
  return reason === "not_member" ? "not_member" : reason === "league_not_found" ? "league_not_found" : "friend_leagues_unavailable";
}
