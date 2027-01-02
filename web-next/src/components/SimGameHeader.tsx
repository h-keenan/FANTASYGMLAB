"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { PlaceButton } from "@/components/PlaceButton";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { SimGlyph } from "@/components/SimGlyph";
import { simStatusChips, simCompactSeason, simCompactWeek } from "@/lib/bottomNav";
import { simFmtRecord, type SimGame } from "@/lib/simGame";
import type { SimTab } from "@/lib/simGameFlow";

const PlaceSwitcherSheet = dynamic(() => import("@/components/PlaceSwitcher").then((m) => m.PlaceSwitcherSheet), { ssr: false });

export const SIM_ICON_BTN = "inline-flex shrink-0 items-center justify-center";
export const SIM_ICON_STYLE = { width: "var(--touch-target-min)", height: "var(--touch-target-min)", color: "var(--color-text-secondary)" } as const;

/**
 * The phone game header, on the same V2 anatomy as the Desk shell header (UI pass 7, docs/audits/2026-11-header-rewrite.md): ONE 52px row (back
 * to All games, the product tile that opens the one header menu, your team as a tappable crest chip whose name wraps and never truncates, with the week, season and record as its second
 * line, the bell, search, the game menu). The glance chips used to be a ribbon row of their own under it; merged, the game chrome is one bar. Phones only (md:hidden); desktop keeps its own header. Mobile twin: mobile/src/components/SimGameHeader.tsx.
 */
export function SimGameHeader({ game, onHub, onTeam, onMore, onSearch, bell }: { game: SimGame; onHub: () => void; onTeam: (teamId: string) => void; onMore: () => void; /** Search finds players of THIS game (the Players tab and its search box), not the real NFL. */ onSearch: () => void; bell?: ReactNode }) {
  const you = game.you;
  const season = simCompactSeason(game.dynasty);
  const drafting = game.phase === "draft";
  const showTeam = Boolean(you) && !drafting;
  // The same product tile and menu as every other header: the controller says "Fantasy Sim", one tap opens the switcher.
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const place = { kind: "solo", gameId: game.id } as const;
  return (
    <header className="sim-game-header md:hidden" data-testid="sim-game-header">
      <div className="sim-game-header-row">
        <button type="button" className={SIM_ICON_BTN} style={SIM_ICON_STYLE} onClick={onHub} aria-label="Back to all games">
          <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <PlaceButton compact place={place} open={switcherOpen} onOpen={() => setSwitcherOpen(true)} />
        {showTeam && you ? (
          <button type="button" className="sim-team-chip" onClick={() => you.team_id && onTeam(you.team_id)} data-testid="sim-team-chip">
            {/* Under 360px the crest steps aside so the team name gets the room (two lines at most); the name itself still says whose team it is. */}
            <span className="inline-flex shrink-0 max-[359.98px]:hidden"><SimTeamLogo name={you.name} seat={you.team_id} size="chip" /></span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="narrow-clamp-2 break-words text-sm font-extrabold leading-tight" title={you.name}>{you.name}</span>
              {/* Week, season and record ride in the chip's second line (they used to be a ribbon row of their own). */}
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption font-bold leading-tight" style={{ color: "var(--color-text-secondary)" }}>
                <span style={{ color: "var(--color-accent)" }} data-testid="game-heading-phone">{simCompactWeek(game)}</span>
                {season ? <span data-testid="dynasty-progress-phone" title="Season">{season}</span> : null}
                <span>{simFmtRecord(you)}</span>
              </span>
            </span>
            <span className="sr-only">. Your team, open team</span>
          </button>
        ) : drafting ? (
          // The draft room's immersive minimal chrome: back + title on ONE line, no ribbon row under it.
          <h2 className="min-w-0 flex-1 text-sm font-extrabold" style={{ color: "var(--color-accent)" }} data-testid="game-heading-phone">{simCompactWeek(game)}</h2>
        ) : (
          <span className="flex-1" />
        )}
        {bell}
        {/* Under 360px the team name needs this room; the menu and the Players tab open the same search. */}
        <button type="button" className={`${SIM_ICON_BTN}${showTeam ? " max-[359.98px]:hidden" : ""}`} style={SIM_ICON_STYLE} onClick={onSearch} aria-label="Search players in this game">
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>
        <button type="button" className={SIM_ICON_BTN} style={SIM_ICON_STYLE} onClick={onMore} aria-haspopup="dialog" aria-label="Game menu: rules, reset week, delete">
          <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
      </div>
      {switcherOpen ? <PlaceSwitcherSheet open={switcherOpen} onClose={() => setSwitcherOpen(false)} place={place} onSearch={onSearch} /> : null}
    </header>
  );
}

/** The pre-advance notes as small tappable chips under the header (phones). Each jumps to the tab that fixes it. */
export function SimStatusChips({ game, onTab }: { game: SimGame; onTab: (tab: SimTab) => void }) {
  const chips = simStatusChips(game.pending, game);
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 md:hidden" role="group" aria-label="Before you advance" data-testid="sim-status-chips">
      {chips.map((chip) => {
        const color = chip.tone === "warning" ? "var(--color-warning)" : "var(--color-accent)";
        return (
          <button
            key={chip.key}
            type="button"
            className="inline-flex items-center gap-1.5 px-3 text-xs font-bold"
            style={{
              minHeight: "var(--touch-target-min)",
              borderRadius: "var(--radius-pill)",
              color,
              border: `1px solid color-mix(in srgb, ${color} 45%, transparent)`,
              background: `color-mix(in srgb, ${color} 10%, transparent)`,
            }}
            onClick={() => onTab(chip.tab)}
          >
            <SimGlyph name={chip.tone === "warning" ? "alert" : "trade"} size={14} />
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}
