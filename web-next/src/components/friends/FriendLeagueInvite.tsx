"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SkeletonCard } from "@/components/Skeleton";
import { Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import {
  INVITE_BODY,
  INVITE_COPIED_LABEL,
  INVITE_COPY_LABEL,
  INVITE_HOME_LABEL,
  INVITE_TITLE,
  INVITE_WHO_LABEL,
  friendJoinLink,
  friendJoinLinkDisplay,
  friendReasonMessage,
  friendsUnavailable,
  seatsLine,
  type FriendLeague,
} from "@/lib/friendLeagues";
import { MemberRows, ReportPanel, type ReportTarget } from "./FriendMembers";
import { FriendGlyph } from "./FriendGlyph";
import { PracticeNote, failureText, muted } from "./FriendParts";

const REFRESH_MS = 15_000;

/** Step 5: the link, who has joined, and the practice note. Web copies the link (the app opens its share sheet). */
export function FriendLeagueInvite({ code }: { code: string }) {
  const [league, setLeague] = useState<FriendLeague | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getFriendLeague(code)
        .then((res) => {
          if (cancelled) return;
          if (res.league) {
            setLeague(res.league);
            setError(null);
          } else if (friendsUnavailable(res) || res.reason === "league_not_found" || res.reason === "not_member") setGone(true);
          else setError(friendReasonMessage(res.reason));
        })
        .catch((e) => !cancelled && setError(failureText(e)));
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [code, attempt]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(friendJoinLink(code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // No clipboard permission: say so, the link is on screen to copy by hand.
      setError("Couldn't copy the link. Select it on screen and copy it by hand.");
    }
  };

  if (gone) {
    return (
      <main className="page-shell">
        <EmptyState title="League not found" subtitle={friendReasonMessage("league_not_found")} centered />
      </main>
    );
  }
  if (error && !league) return <main className="page-shell"><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></main>;
  if (!league) return <main className="page-shell"><SkeletonCard lines={6} /></main>;

  return (
    <main className="page-shell flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-extrabold">{INVITE_TITLE}</h1>
        <p className="text-sm" style={muted}>{INVITE_BODY}</p>
      </div>
      <Surface variant="primary">
        <div className="flex items-center gap-3">
          <span style={{ color: "var(--color-accent)" }}><FriendGlyph name="link" size={24} /></span>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-base font-bold select-all" data-testid="invite-link">{friendJoinLinkDisplay(league.code)}</span>
            <span className="text-sm" style={muted}>Or tell them the code <span className="font-bold select-all" data-testid="invite-code">{league.code}</span></span>
          </div>
        </div>
      </Surface>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{INVITE_WHO_LABEL}</h2>
        <span className="text-sm font-semibold tabular-nums" style={muted}>{seatsLine(league)}</span>
      </div>
      <MemberRows league={league} onLeague={setLeague} onReport={setReport} onError={setError} />
      {report ? <ReportPanel code={league.code} target={report} onClose={() => setReport(null)} /> : null}
      <PracticeNote />
      {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
      <Button fullWidth onClick={copy}>{copied ? INVITE_COPIED_LABEL : INVITE_COPY_LABEL}</Button>
      <Link href={`/friends/${league.code}`} className="min-h-11 py-3 text-center text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
        {INVITE_HOME_LABEL}
      </Link>
    </main>
  );
}
