"use client";

import { teamLogoUrl } from "@/lib/avatarFallback";
import type { DayGame } from "@/lib/todayDay";

/**
 * The day's NFL games as one horizontal strip (twin of mobile/src/components/TodayScoreStrip.tsx): per game the two teams
 * (logo and code) with their scores once the game has started, and "Q4 2:11", "Final" or the kickoff time under them.
 * Renders nothing without a game. The games come from lib/todayDay.ts todayGames (the players in this matchup).
 */
export function TodayScoreStrip({ games }: { games: ReadonlyArray<DayGame> }) {
  if (games.length === 0) return null;
  return (
    <section aria-label="Today's games" data-testid="today-score-strip">
      <ul className="today-strip glass-surface" role="list">
        {games.map((g) => (
          <li key={g.key} className="today-strip-game" data-state={g.state} data-testid="today-strip-game">
            {[g.away, g.home].map((side) => {
              const logo = g.fictional ? null : teamLogoUrl(side.code);
              return (
                <span key={side.code} className="today-strip-team">
                  {/* 20px remote crest: the optimizer adds nothing at this size. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {logo ? <img src={logo} alt="" width={20} height={20} loading="lazy" decoding="async" className="today-strip-logo" /> : null}
                  <span className="today-strip-code">{side.code}</span>
                  <span className="today-strip-score">{side.score ?? ""}</span>
                </span>
              );
            })}
            {g.status ? <span className="today-strip-status" data-live={g.state === "live" ? "true" : undefined}>{g.status}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
