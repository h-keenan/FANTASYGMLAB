import {
  DESK_PREVIEW_ALT,
  DESK_PREVIEW_GAME,
  DESK_PREVIEW_LEAGUES,
  DESK_PREVIEW_PLAYERS,
  DESK_PREVIEW_PLAYERS_TITLE,
  DESK_PREVIEW_SUMMARY,
  DESK_PREVIEW_TITLE,
} from "@/lib/deskPreviewSample";

import "./ui.css";

/**
 * The first-screen visual (web twin of mobile/src/components/DeskPreview.tsx): a preview of The Desk, drawn from made-up data
 * (lib/deskPreviewSample.ts). No player photos, NFL logos or team marks: a player is initials in a plain circle. It is ONE
 * swappable component: replace this file (and the app twin) to change the visual; callers only give it room to fill. The panel
 * is a fixed dark surface in both themes. Decorative for assistive tech except one plain label.
 */
export function DeskPreview() {
  return (
    <div className="desk-preview" role="img" aria-label={DESK_PREVIEW_ALT} data-testid="desk-preview">
      <div className="desk-preview-panel" aria-hidden="true">
        <p className="desk-preview-title">{DESK_PREVIEW_TITLE}</p>
        <p className="desk-preview-sub">{DESK_PREVIEW_SUMMARY}</p>
        <div className="desk-preview-list">
          {DESK_PREVIEW_LEAGUES.map((l) => (
            <div key={l.key} className="desk-preview-row">
              <span className="desk-preview-main">
                <span className="desk-preview-name">{l.name}</span>
                <span className="desk-preview-sub" data-positive={l.winning ? "true" : undefined}>
                  {l.status}
                </span>
              </span>
              {l.mine !== null && l.theirs !== null ? (
                <span className="desk-preview-scores">
                  <span>{l.mine}</span>
                  <span className="desk-preview-sub">{l.theirs}</span>
                </span>
              ) : null}
            </div>
          ))}
        </div>
        <p className="desk-preview-heading">{DESK_PREVIEW_PLAYERS_TITLE}</p>
        <div className="desk-preview-list">
          {DESK_PREVIEW_PLAYERS.map((p) => (
            <div key={p.initials} className="desk-preview-row">
              <span className="desk-preview-initials">{p.initials}</span>
              <span className="desk-preview-main">
                <span className="desk-preview-name">{p.name}</span>
              </span>
              <span className="desk-preview-delta">{p.points}</span>
            </div>
          ))}
        </div>
        <div className="desk-preview-list">
          <div className="desk-preview-row">
            <span className="desk-preview-main">
              <span className="desk-preview-name">
                {DESK_PREVIEW_GAME.away} {DESK_PREVIEW_GAME.awayScore}, {DESK_PREVIEW_GAME.home} {DESK_PREVIEW_GAME.homeScore}
              </span>
              <span className="desk-preview-sub">{DESK_PREVIEW_GAME.clock}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
