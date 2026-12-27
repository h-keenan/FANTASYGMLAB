"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { DeskHeader } from "@/components/desk/DeskHeader";
import { DeskPanelView } from "@/components/desk/DeskPanels";
import { DeskList, DestinationRow, SkeletonRows } from "@/components/desk/DeskParts";
import { useAuth } from "@/context/AuthContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { deskLeagueRows, deskSummary, isBeginnerMode } from "@/lib/desk";
import { deskIsLive, deskPanels, updatedAgo } from "@/lib/deskPanels";
import { useDesk } from "@/lib/useDesk";

import "./desk.css";

function NoLeague() {
  return (
    <div className="desk-empty" data-testid="desk-no-league">
      <p className="desk-note">Connect a league to see your scores and what to do next. We only read it, we never change your lineup.</p>
      <DeskList>
        <DestinationRow title="Connect a league" subtitle="Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague" href="/connect-league" />
        <DestinationRow title="Try the sample league" subtitle="Made-up league, no account needed" href="/sample-league" />
        <DestinationRow title="Play a practice season" subtitle="Draft a team and play a full season" href="/gm-game" />
      </DeskList>
    </div>
  );
}

/** Live refresh, no faster than the server's own hint (lib live policy: 30 s or slower). */
const POLL_MS = 30_000;

/**
 * THE DESK: the home of everything, drawn as a live display. One panel per league (your score, theirs, one starter on his
 * team's colour), Your players, NFL games; Trades, Waivers and News are panels too once switched on in Desk settings. Every panel
 * opens an existing full page (never a pop-up). Home uses only the glance response, refreshed every 30 s while the Desk is
 * visible and something is live; otherwise it shows when the data was read.
 */
export function DeskPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const mode = isBeginnerMode(level) ? "beginner" : "advanced";
  const [now, setNow] = useState(() => new Date());
  const live = deskIsLive(desk.glance);
  const refresh = desk.refresh;

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Poll only while the page is visible AND a game is live; stop the moment either is false.
  useEffect(() => {
    if (!live) return;
    const tick = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const id = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [live, refresh]);

  // "Updated 2 min ago" ticks over once a minute while nothing is live.
  useEffect(() => {
    if (live) return;
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, [live]);

  const glance = desk.glance;
  const panels = useMemo(() => (glance ? deskPanels(glance, desk.layout, mode, { now }) : []), [glance, desk.layout, mode, now]);
  if (authLoading || !session) return <SkeletonRows />;

  const rows = glance ? deskLeagueRows(glance, { now, beginner: mode === "beginner" }) : [];
  const summary = glance && mode === "advanced" ? deskSummary(rows) : "";
  const updated = !live && glance ? updatedAgo(glance.updated_at, now) : "";

  return (
    <main className="desk" data-testid="desk" aria-labelledby="desk-title">
      <DeskHeader summary={summary} settingsHref="/desk/settings" />

      {desk.state === "loading" ? <SkeletonRows count={4} /> : null}
      {desk.state === "offline" ? (
        <p className="desk-note" role="status" data-testid="desk-offline">
          You are offline. Your leagues will show here when you are back online.
        </p>
      ) : null}
      {desk.state === "no_league" ? <NoLeague /> : null}

      {desk.state === "ready" && glance ? (
        <>
          {desk.stale ? (
            <p className="desk-note" role="status" data-testid="desk-stale">
              Showing what we had last. Scores update when you are back online.
            </p>
          ) : null}
          <div className="desk-grid" data-testid="desk-grid">
            {panels.map((panel) => (
              <DeskPanelView key={panel.id} panel={panel} />
            ))}
          </div>
          {updated ? (
            <p className="desk-note" data-testid="desk-updated">
              {updated}
            </p>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
