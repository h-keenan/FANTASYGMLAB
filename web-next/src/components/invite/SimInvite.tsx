"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { InviteFeatures } from "@/components/invite/InviteFeatures";
import { LeagueCrest } from "@/components/LeagueCrest";
import { SignInForm } from "@/components/SignInForm";
import { SkeletonBlock, SkeletonRegion } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { rememberReturnPath } from "@/lib/landingEntry";
import {
  INVITE_COPY,
  inviteCanJoin,
  inviteCanRetry,
  inviteFacts,
  inviteHostLine,
  inviteLeagueName,
  inviteSeats,
  inviteStateCopy,
  inviteView,
  type SimInvite as SimInviteData,
  type SimInvitePreview,
} from "@/lib/simInvite";
import { rememberJoinIntent } from "@/lib/simJoinIntent";

const muted = { color: "var(--color-text-secondary)" } as const;
const SEAT = 44;

/** The invite card's shape while the league is being read, so nothing else (and never the old sign-in box) flashes first. */
export function InviteSkeleton() {
  return (
    <main className="page-shell page-shell-app">
      <SkeletonRegion label="league invite" className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8">
        <Surface padding="lg" className="flex flex-col gap-3">
          <SkeletonBlock width="40%" height={12} />
          <SkeletonBlock width="75%" height={28} />
          <SkeletonBlock width="90%" height={14} />
          <div className="flex gap-3"><SkeletonBlock width={SEAT} height={SEAT} radius="50%" /><SkeletonBlock width={SEAT} height={SEAT} radius="50%" /><SkeletonBlock width={SEAT} height={SEAT} radius="50%" /></div>
          <SkeletonBlock height={44} radius="var(--radius-control)" />
        </Surface>
        <div className="flex flex-col gap-3"><SkeletonBlock width="55%" height={24} /><SkeletonBlock height={140} radius="var(--radius-panel)" /></div>
      </SkeletonRegion>
    </main>
  );
}

function Seats({ code, invite }: { code: string; invite: SimInviteData }) {
  const seats = inviteSeats(invite);
  return (
    <ul className="flex flex-wrap gap-3" aria-label={`${invite.seats_filled ?? 0} of ${invite.teams ?? 0} seats taken`}>
      {seats.map((s, i) => (
        <li key={s.key} aria-label={s.label} className="inline-flex" style={{ width: SEAT, height: SEAT }}>
          {s.open ? (
            <span className="inline-flex items-center justify-center rounded-full" style={{ width: SEAT, height: SEAT, border: "1px dashed var(--color-text-muted)", color: "var(--color-text-muted)" }}>
              <Icon name="plus" size="sm" />
            </span>
          ) : (
            <LeagueCrest leagueId={`${code}-${i}`} name={s.name ?? "?"} size={SEAT} />
          )}
        </li>
      ))}
    </ul>
  );
}

function Facts({ invite }: { invite: SimInviteData }) {
  return (
    <ul className="flex flex-col gap-2">
      {inviteFacts(invite).map((f) => (
        <li key={f.glyph} className="flex items-center gap-3 text-base">
          <span style={{ color: "var(--color-accent)" }}><Icon name={f.glyph} size="md" /></span>
          <span className="min-w-0">{f.strong ? <strong className="font-extrabold">{f.strong}</strong> : null}{f.strong ? " " : ""}{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

type Mode = "invite" | "create" | "signin";

/**
 * The page a signed-out person sees at /join/CODE: who invited them to which Fantasy Sim league, how full it is, one button to make a free
 * account and join, and what FantasyDesk is. The account form opens right here (so a closed tab, an email link or a social sign-in all come
 * back to this page, lib/landingEntry); the join itself runs once they are back and signed in (components/invite/JoinAfterAccount.tsx).
 * App twin: mobile/src/components/SimInvite.tsx.
 */
export function SimInviteSignedOut({ code }: { code: string }) {
  const [preview, setPreview] = useState<SimInvitePreview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<Mode>("invite");

  useEffect(() => {
    let cancelled = false;
    api.previewSimInvite(code).then((p) => !cancelled && setPreview(p));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  if (!preview) return <InviteSkeleton />;
  const view = inviteView(preview);
  const invite = preview.invite;
  const canJoin = inviteCanJoin(view);

  // Open the account form. Asking to join is remembered first; the page to come back to is remembered for the email link and social sign-in.
  const ask = (next: Exclude<Mode, "invite">) => {
    if (canJoin) rememberJoinIntent(code);
    rememberReturnPath(`/join/${encodeURIComponent(code)}`);
    setMode(next);
  };

  const state = inviteStateCopy(view, invite);
  const showCard = view === "open" && invite;

  const account = mode === "invite" ? null : (
    <div className="flex flex-col gap-3" data-testid="invite-account">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-extrabold">{mode === "signin" ? INVITE_COPY.accountTitleSignIn : INVITE_COPY.accountTitle}</h2>
        {canJoin ? <p className="text-sm" style={muted}>{INVITE_COPY.accountLine}</p> : null}
      </div>
      <SignInForm onSignedIn={() => undefined} />
      <button type="button" className="min-h-11 self-start text-sm font-semibold" style={{ color: "var(--color-accent)" }} onClick={() => setMode("invite")}>
        {INVITE_COPY.accountBack}
      </button>
    </div>
  );

  const actions = (
    <div className="flex flex-col gap-2">
      <Button fullWidth onClick={() => ask("create")}>{canJoin ? INVITE_COPY.create : INVITE_COPY.createOnly}</Button>
      <button type="button" className="min-h-11 text-center text-base font-semibold" style={{ color: "var(--color-accent)" }} onClick={() => ask("signin")}>
        {INVITE_COPY.haveAccount}
      </button>
      {canJoin ? <p className="text-center text-sm" style={muted}>{INVITE_COPY.free}</p> : null}
    </div>
  );

  const card = showCard ? (
    <Surface variant="primary" padding="lg" className="flex flex-col gap-4" testId="invite-card">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-extrabold uppercase tracking-widest" style={{ color: "var(--color-accent)" }}>{INVITE_COPY.eyebrow}</span>
        <h1 className="break-words text-3xl font-extrabold" data-testid="invite-title">{inviteLeagueName(invite)}</h1>
        <p className="break-words text-base" style={muted}>{inviteHostLine(invite)}</p>
      </div>
      <Seats code={code} invite={invite} />
      <Facts invite={invite} />
      {account ?? actions}
    </Surface>
  ) : (
    <Surface variant="primary" padding="lg" className="flex flex-col gap-4" testId="invite-card">
      <div className="flex flex-col gap-1" role={view === "offline" || view === "busy" ? "alert" : undefined}>
        <h1 className="break-words text-2xl font-extrabold" data-testid="invite-title">{state.title}</h1>
        <p className="text-base" style={muted}>{state.body}</p>
      </div>
      {invite && (view === "full" || view === "started") ? <Seats code={code} invite={invite} /> : null}
      {inviteCanRetry(view) ? (
        <Button fullWidth onClick={() => { setPreview(null); setAttempt((n) => n + 1); }}>{INVITE_COPY.tryAgain}</Button>
      ) : account ?? actions}
    </Surface>
  );

  return (
    <main className="page-shell page-shell-app">
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8">
        {card}
        <InviteFeatures />
      </div>
    </main>
  );
}
