"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { DeskHeader } from "@/components/desk/DeskHeader";
import { DeskPanelCard } from "@/components/desk/DeskPanelCard";
import { DeskPanelSheet } from "@/components/desk/DeskPanelSheet";
import { DeskList, DestinationRow, SkeletonRows } from "@/components/desk/DeskParts";
import { useAuth } from "@/context/AuthContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { deskLeagueRows, deskSummary, isBeginnerMode } from "@/lib/desk";
import { deskPanels, type DeskPanel } from "@/lib/deskPanels";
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

/**
 * THE DESK: the home of everything. Signed-in landing, first tab. A grid of small panels (title, one big fact, one short line);
 * tapping one opens its rows in the shared Sheet. Panels are the person's own (Desk settings); a panel with no real data hides
 * itself. Phone: two columns that fit one screen, one column at 320pt or large text. Desktop: a wider grid beside the side menu.
 * Home uses only the glance response; nothing else loads until a panel opens. `?panel=<id>` opens a panel (linkable).
 */
const PANEL_PARAM = "panel";

export function DeskPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const mode = isBeginnerMode(level) ? "beginner" : "advanced";
  const now = useMemo(() => new Date(), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fromUrl, setFromUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // A linked panel opens once the panels exist; the URL is kept in step without adding history entries (the Sheet owns back).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the URL once on mount
    setFromUrl(new URLSearchParams(window.location.search).get(PANEL_PARAM));
  }, []);

  const glance = desk.glance;
  const panels = useMemo(() => (glance ? deskPanels(glance, desk.layout, mode, { now }) : []), [glance, desk.layout, mode, now]);
  const activeId = openId ?? fromUrl;
  const active = panels.find((p) => p.id === activeId) ?? null;

  const open = useCallback((panel: DeskPanel) => {
    setOpenId(panel.id);
    const url = new URL(window.location.href);
    url.searchParams.set(PANEL_PARAM, panel.id);
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const close = useCallback(() => {
    setOpenId(null);
    setFromUrl(null);
    const url = new URL(window.location.href);
    url.searchParams.delete(PANEL_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  if (authLoading || !session) return <SkeletonRows />;

  const rows = glance ? deskLeagueRows(glance, { now, beginner: mode === "beginner" }) : [];
  const summary = glance ? (mode === "beginner" ? "" : deskSummary(rows)) : "";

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
              <DeskPanelCard key={panel.id} panel={panel} onOpen={open} />
            ))}
          </div>
        </>
      ) : null}
      <DeskPanelSheet panel={active} onClose={close} onRetry={desk.reload} />
    </main>
  );
}
