import { SCOREBOARD_ALT, SCOREBOARD_BLOCKS, SCOREBOARD_GAMES } from "@/lib/scoreboardSample";

import "./ui.css";

/**
 * The first-screen visual (web twin of mobile/src/components/ScoreboardHero.tsx): three strong colour blocks with our own
 * scoreboard of made-up teams in front. No player photos, NFL logos or team marks (rights undecided). It is ONE swappable
 * component: replace this file (and the app twin) to change the visual; callers only give it room to fill. Data lives in
 * lib/scoreboardSample.ts. Decorative for assistive tech except one plain label.
 */
export function ScoreboardHero() {
  return (
    <div className="scoreboard-hero" role="img" aria-label={SCOREBOARD_ALT} data-testid="scoreboard-hero">
      <div className="scoreboard-blocks" aria-hidden="true">
        {SCOREBOARD_BLOCKS.map((color) => (
          <span key={color} style={{ background: color }} />
        ))}
      </div>
      <div className="scoreboard-panel" aria-hidden="true">
        {SCOREBOARD_GAMES.map((game) => (
          <div key={game.key} className="scoreboard-game">
            {[game.away, game.home].map((team) => (
              <div key={team.code} className="scoreboard-team">
                <span className="scoreboard-code">{team.code}</span>
                <span className="scoreboard-name">{team.name}</span>
                <span className="scoreboard-score">{game.live ? team.score : ""}</span>
              </div>
            ))}
            <span className="scoreboard-status" data-live={game.live ? "true" : undefined}>
              {game.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
