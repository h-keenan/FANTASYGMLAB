"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";

import { BeginnerDesk } from "@/components/desk/BeginnerDesk";
import {
  ActionRow,
  DeskList,
  DeskSection,
  DestinationRow,
  IdeaRow,
  LeagueRow,
  PlayersOnNow,
  SkeletonRows,
} from "@/components/desk/DeskParts";
import { useAuth } from "@/context/AuthContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import {
  deskActions,
  deskAvailability,
  deskLeagueRows,
  deskNews,
  deskPlayersOn,
  deskSummary,
  deskTradeIdeas,
  deskWaiverTargets,
  isBeginnerMode,
  type GlanceLike,
} from "@/lib/desk";
import { visibleSections, type DeskSectionDef } from "@/lib/deskSections";
import { OPEN_SEARCH_EVENT } from "@/lib/orbSearch";
import { MANAGE_LEAGUES_PATH } from "@/lib/retiredRoutes";
import { useDesk } from "@/lib/useDesk";

import "./desk.css";

/** Sections that live in the wide column on desktop; the rest sit in the narrow one. Phones stack everything in layout order. */
const WIDE = new Set(["league_scores", "needs_attention", "trade_ideas"]);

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

function sectionBody(def: DeskSectionDef, glance: GlanceLike, onRetry: () => void, now: Date): ReactNode {
  switch (def.id) {
    case "league_scores": {
      const rows = deskLeagueRows(glance, { now });
      return (
        <DeskList>
          {rows.map((r) => (
            <LeagueRow key={r.leagueId} row={r} onRetry={onRetry} />
          ))}
        </DeskList>
      );
    }
    case "needs_attention":
      return (
        <DeskList>
          {deskActions(glance).map((a) => (
            <ActionRow key={a.id} item={a} />
          ))}
        </DeskList>
      );
    case "players_on_now":
      return <PlayersOnNow players={deskPlayersOn(glance)} />;
    case "trade_ideas":
      return (
        <DeskList>
          {deskTradeIdeas(glance).map((i) => (
            <IdeaRow key={i.id} item={i} segment="trade-hub" />
          ))}
        </DeskList>
      );
    case "waiver_targets":
      return (
        <DeskList>
          {deskWaiverTargets(glance).map((i) => (
            <IdeaRow key={i.id} item={i} segment="waivers" />
          ))}
        </DeskList>
      );
    case "news":
      return (
        <DeskList>
          {deskNews(glance).map((i) => (
            <IdeaRow key={i.id} item={i} segment="dashboard" />
          ))}
        </DeskList>
      );
    default:
      return null;
  }
}

function RowSection({ def }: { def: DeskSectionDef }) {
  switch (def.id) {
    case "practice_season":
      return <DestinationRow title="Practice season" subtitle="Draft a team and play a full season" href="/gm-game" />;
    case "assistant":
      return <DestinationRow title="Search FantasyDesk" subtitle="Find any page, player or tool" onPress={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))} />;
    case "connect_league":
      return <DestinationRow title="Connect a league" subtitle="Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague" href="/connect-league" />;
    case "exposure":
      return <DestinationRow title="Exposure" subtitle="Who you own across every league" href={`${MANAGE_LEAGUES_PATH}?view=exposure`} />;
    default:
      return null;
  }
}

/**
 * THE DESK: the home of everything. Signed-in landing, first tab. Leagues with scores, what needs attention, players on now,
 * then calm rows. Sections are the person's own (Edit); a section with no data hides itself. The Beginner Desk (experience
 * level beginner or new_to_fantasy) is a separate, simpler page with the same data.
 */
export function DeskPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const beginner = isBeginnerMode(level);
  const now = useMemo(() => new Date(), []);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  if (authLoading || !session) return <SkeletonRows />;
  if (beginner) return <BeginnerDesk desk={desk} />;

  const glance = desk.glance;
  const rows = glance ? deskLeagueRows(glance, { now }) : [];
  const summary = glance ? deskSummary(rows) : "";
  const have = deskAvailability(glance);
  const sections = glance ? visibleSections(desk.layout, have) : [];
  const lists = sections.filter((s) => !s.row);
  const destinations = sections.filter((s) => s.row);
  const retry = desk.reload;

  return (
    <main className="desk" data-testid="desk" aria-labelledby="desk-title">
      <header className="desk-head">
        <div>
          <h1 id="desk-title" className="desk-title">
            The Desk
          </h1>
          {summary ? <p className="desk-summary">{summary}</p> : null}
        </div>
        {desk.state === "ready" ? (
          <Link href="/desk/edit" className="desk-edit">
            Edit
          </Link>
        ) : null}
      </header>

      {desk.state === "loading" ? <SkeletonRows /> : null}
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
          <div className="desk-cols">
            {[lists.filter((s) => WIDE.has(s.id)), lists.filter((s) => !WIDE.has(s.id))].map((column, i) => (
              <div className="desk-col" key={i}>
                {column.map((def) => (
                  <DeskSection key={def.id} title={def.id === "league_scores" ? "Your leagues" : def.title} testId={`desk-section-${def.id}`}>
                    {sectionBody(def, glance, retry, now)}
                  </DeskSection>
                ))}
              </div>
            ))}
          </div>
          <DeskList>
            {destinations.map((def) => (
              <RowSection key={def.id} def={def} />
            ))}
            <DestinationRow title="Manage leagues" subtitle="Add, archive or restore a league and see your standing" href={MANAGE_LEAGUES_PATH} />
            <DestinationRow title="News" subtitle="NFL news and your league's weekly recap" href="/news" />
          </DeskList>
        </>
      ) : null}
    </main>
  );
}
