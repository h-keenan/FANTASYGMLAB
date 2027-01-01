"use client";

import Link from "next/link";

import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { gameHref } from "@/lib/nflGames";
import type { DayGame } from "@/lib/todayDay";

/**
 * The day's NFL games as one horizontal strip (twin of mobile/src/components/TodayScoreStrip.tsx): per game the two teams
 * (helmet and code) with their scores once the game has started, and "Q4 2:11", "Final" or the kickoff time under them.
 * Each real game is a link to its own page (/nfl-games). Renders nothing without a game. The games come from lib/todayDay.ts todayGames (the players in this matchup).
 */
export function TodayScoreStrip({ games }: { games: ReadonlyArray<DayGame> }) {
  if (games.length === 0) return null;
  return (
    <section aria-label="Today's games" data-testid="today-score-strip">
      <ul className="today-strip glass-surface" role="list">
        {games.map((g) => {
          const body = (
            <>
              {[g.away, g.home].map((side) => (
                <span key={side.code} className="today-strip-team">
                  {g.fictional ? null : <TeamHelmet team={side.code} />}
                  <span className="today-strip-code">{side.code}</span>
                  <span className="today-strip-score">{side.score ?? ""}</span>
                </span>
              ))}
              {g.status ? <span className="today-strip-status" data-live={g.state === "live" ? "true" : undefined}>{g.status}</span> : null}
            </>
          );
          // A real game opens its own page; the sample league's made-up teams have none.
          return (
            <li key={g.key} className="today-strip-game" data-state={g.state} data-testid="today-strip-game" data-linked={g.fictional ? undefined : "true"}>
              {g.fictional ? (
                body
              ) : (
                <Link href={gameHref({ away: g.away.code, home: g.home.code })} className="today-strip-link" aria-label={`${g.away.code} at ${g.home.code}${g.status ? `, ${g.status}` : ""}. Open the game`}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
