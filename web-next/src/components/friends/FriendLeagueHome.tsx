"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SkeletonCard } from "@/components/Skeleton";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { Icon } from "@/components/ui/Icon";
import { PhotoCard } from "@/components/ui/PhotoCard";
import { readFavoriteTeam } from "@/lib/favoriteTeam";
import { Collapse } from "@/components/ui/Presence";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow, Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { LESSONS, exampleForTeam, lessonsDoneLine } from "@/lib/beginnerLessons";
import {
  CLOSE_COPY,
  COUNTDOWN_BODY,
  HOME_FRIENDS_LABEL,
  HOME_INVITE_MORE,
  HOME_LEARN_LABEL,
  HOME_PRACTICE,
  LEAVE_COPY,
  MANAGE_TITLE,
  REPORT_COPY,
  draftCountdown,
  friendReasonMessage,
  friendsUnavailable,
  whoJoinedLine,
  type FriendLeague,
} from "@/lib/friendLeagues";
import { useRouter } from "@/lib/useAppRouter";
import { MemberRows, ReportPanel, type ReportTarget } from "./FriendMembers";
import { FriendLeagueGone, MemberAvatar, PracticeNote, failureText, goneReason, muted, type FriendGoneReason } from "./FriendParts";

function Ring({ progress, value, unit, label }: { progress: number; value: string; unit: string; label: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div role="img" aria-label={label} className="relative flex-none" style={{ width: 72, height: 72 }}>
      <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
        <circle cx="36" cy="36" r={r} fill="none" stroke="var(--color-border)" strokeWidth="5" />
        <circle cx="36" cy="36" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} transform="rotate(-90 36 36)" />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-tight" aria-hidden="true">
        <span className="text-lg font-extrabold tabular-nums">{value}</span>
        <span className="text-caption" style={muted}>{unit}</span>
      </span>
    </div>
  );
}

function Dots() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
      <circle cx="4" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="16" cy="10" r="1.6" />
    </svg>
  );
}

/** Step 6: the league home. Countdown, friends, the practice draft, the five lessons, the practice note. Mobile twin: mobile/src/components/friends/FriendLeagueHome.tsx. */
export function FriendLeagueHome({ code }: { code: string }) {
  const router = useRouter();
  const [league, setLeague] = useState<FriendLeague | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [learnFailed, setLearnFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<FriendGoneReason | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const countdown = useMemo(() => draftCountdown(new Date()), []);
  const [practicePlayer] = useState(() => exampleForTeam(readFavoriteTeam()) ?? exampleForTeam("DET"));

  useEffect(() => {
    let cancelled = false;
    api
      .getFriendLeague(code)
      .then((res) => {
        if (cancelled) return;
        if (res.league) setLeague(res.league);
        else if (friendsUnavailable(res) || res.reason === "league_not_found" || res.reason === "not_member") setGone(goneReason(res.reason));
        else setError(friendReasonMessage(res.reason));
      })
      .catch((e) => !cancelled && setError(failureText(e)));
    api
      .getLearnProgress()
      .then((res) => {
        if (cancelled) return;
        // A failed read is not "no lessons done": keep what we had and say so, with Retry.
        if (res.ok) setDone(res.done ?? []);
        setLearnFailed(!res.ok);
      })
      .catch(() => !cancelled && setLearnFailed(true));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  if (gone) return <FriendLeagueGone code={code} reason={gone} />;
  if (error && !league) return <main className="page-shell page-shell-desk"><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></main>;
  if (!league) return <main className="page-shell page-shell-desk"><DeskColumns sideSize="half" main={<SkeletonCard lines={8} />} side={<div className="desk-only"><SkeletonCard lines={8} /></div>} /></main>;

  const practice = async () => {
    const existing = league.practice.game_id;
    if (existing) return router.push(`/gm-game?game=${encodeURIComponent(existing)}`);
    setBusy(true);
    setError(null);
    try {
      const res = await api.practiceFriendLeague(league.code);
      const id = res.league?.practice.game_id;
      if (res.ok && res.league && id) {
        setLeague(res.league);
        router.push(`/gm-game?game=${encodeURIComponent(id)}`);
        return;
      }
      setError(friendReasonMessage(res.reason));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  // Leave / close: one at a time (a second tap while it runs does nothing), the page stays busy once it worked until the route
  // changes, and a failure is shown right under the menu that caused it.
  const leave = async (call: () => Promise<{ ok: boolean; reason: string }>, fallback: string) => {
    if (leaving) return;
    setLeaving(true);
    setMenuError(null);
    try {
      const res = await call();
      if (res.ok) {
        router.replace("/dashboard");
        return;
      }
      setMenuError(friendReasonMessage(res.reason) || fallback);
    } catch (e) {
      setMenuError(failureText(e));
    }
    setLeaving(false);
  };

  const menu: MenuItem[] = [
    { key: "report", label: `${REPORT_COPY.label} league name`, onSelect: () => setReport({ kind: "league_name", label: league.name }) },
    league.is_commissioner
      ? { key: "close", label: CLOSE_COPY.label, destructive: true, confirm: true, onSelect: () => void leave(() => api.closeFriendLeague(league.code), CLOSE_COPY.error) }
      : { key: "leave", label: LEAVE_COPY.label, destructive: true, confirm: true, onSelect: () => void leave(() => api.leaveFriendLeague(league.code), LEAVE_COPY.error) },
  ];
  const first = league.members.slice(0, 4);

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <DeskColumns
        sideSize="half"
        main={
      <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold">{league.name}</h1>
        <Menu label={MANAGE_TITLE} trigger={<Dots />} items={menu} testId="league-menu" />
      </div>
      {menuError ? <p role="alert" className="text-sm" style={muted} data-testid="league-menu-error">{menuError}</p> : null}

      <Surface variant="primary">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-bold">{countdown.title}</h2>
            <p className="text-sm" style={muted}>{COUNTDOWN_BODY}</p>
          </div>
          <Ring progress={countdown.progress} value={countdown.value} unit={countdown.unit} label={countdown.a11y} />
        </div>
      </Surface>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{HOME_FRIENDS_LABEL}</h2>
        <Link href={`/friends/${league.code}/invite`} className="min-h-11 content-center text-sm font-semibold" style={{ color: "var(--color-accent)" }}>{HOME_INVITE_MORE}</Link>
      </div>
      <Surface>
        <button type="button" className="flex w-full flex-col gap-3 text-left" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} data-testid="friends-toggle">
          <span className="flex items-center gap-2">
            {first.map((m) => <MemberAvatar key={m.seat} member={m} size={36} />)}
            {league.seats_open > 0 ? <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-full" style={{ border: "1px solid var(--color-border)", ...muted }}><Icon name="plus" size="sm" /></span> : null}
          </span>
          <span className="text-sm" style={muted}>{whoJoinedLine(league)}</span>
        </button>
      </Surface>
      <Collapse open={expanded}>
        <MemberRows league={league} onLeague={setLeague} onReport={setReport} onError={setError} />
      </Collapse>
      {report ? <ReportPanel code={league.code} target={report} onClose={() => setReport(null)} /> : null}
      </>
        }
        side={
      <>
      <h2 className="text-base font-bold">{HOME_PRACTICE.section}</h2>
      <PhotoCard tall player={practicePlayer} title={HOME_PRACTICE.title} sub={HOME_PRACTICE.kicker} detail={HOME_PRACTICE.body} testId="friends-practice-card">
        <Button loading={busy} onClick={practice} className="self-start" style={{ marginTop: "var(--space-sm)" }}>{league.practice.game_id ? HOME_PRACTICE.again : HOME_PRACTICE.cta}</Button>
      </PhotoCard>
      {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{HOME_LEARN_LABEL}</h2>
        {learnFailed ? null : <span className="text-sm font-semibold" style={muted}>{lessonsDoneLine(done)}</span>}
      </div>
      {learnFailed ? <RefreshFailedStrip text="Couldn't load your lesson progress." onRetry={() => { setLearnFailed(false); setAttempt((n) => n + 1); }} testId="learn-progress-failed" /> : null}
      <Surface padding="none">
        {LESSONS.map((l) => (
          <ListRow
            key={l.key}
            title={l.title}
            subtitle={`${l.minutes} min`}
            avatar={<LessonCheck done={done.includes(l.key)} />}
            chevron
            href={`/learn/${l.key}?league=${league.code}`}
            ariaLabel={`${l.title}, ${l.minutes} minutes${done.includes(l.key) ? ", done" : ""}`}
          />
        ))}
      </Surface>
      <PracticeNote />
      </>
        }
      />
    </main>
  );
}

function LessonCheck({ done }: { done: boolean }) {
  return (
    <span aria-hidden="true" className="inline-flex h-7 w-7 items-center justify-center rounded-full" style={{ border: `2px solid ${done ? "var(--color-accent)" : "var(--color-text-muted)"}`, background: done ? "var(--color-accent)" : "transparent", color: "var(--color-on-accent)" }}>
      {done ? (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
      ) : null}
    </span>
  );
}
