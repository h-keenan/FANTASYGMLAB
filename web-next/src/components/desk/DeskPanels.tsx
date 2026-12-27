"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { teamBlockColor, teamBlockInk } from "@/lib/teamBlockColors";
import { teamLogoUrl } from "@/lib/avatarFallback";
import type { DeskGameRow, DeskPanel } from "@/lib/deskPanels";

import { deskHref } from "./deskHref";
import { DeskWindow } from "./DeskWindow";
import "./desk.css";

/** A number that flashes green for a moment when it goes up. No flash under Reduce Motion; never announced (no live region). */
export function Flash({ value, className = "" }: { value: string | number; className?: string }) {
  const prev = useRef<number | null>(null);
  const [hit, setHit] = useState(false);
  const n = typeof value === "number" ? value : Number.parseFloat(value);
  useEffect(() => {
    const was = prev.current;
    prev.current = Number.isFinite(n) ? n : null;
    if (was !== null && Number.isFinite(n) && n > was) {
      setHit(true);
      const t = window.setTimeout(() => setHit(false), 900);
      return () => window.clearTimeout(t);
    }
  }, [n]);
  return (
    <span className={`${className} desk-num`.trim()} data-hit={hit ? "" : undefined}>
      {value}
    </span>
  );
}

function Logo({ team }: { team: string }) {
  const [failed, setFailed] = useState(false);
  const url = teamLogoUrl(team);
  if (!url || failed) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a small decorative logo from the existing source
  return <img className="desk-logo" src={url} alt="" width={22} height={22} loading="lazy" onError={() => setFailed(true)} />;
}

function LeaguePanel({ panel }: { panel: Extract<DeskPanel, { kind: "league" }> }) {
  const { row, starter } = panel;
  const color = starter ? teamBlockColor(starter.team) : null;
  return (
    <DeskWindow className="desk-panel-window" testId={`desk-panel-${panel.id}`}>
      <Link href={deskHref(panel.target)} className="desk-panel desk-league" style={color ? ({ ["--team-color" as string]: color } as React.CSSProperties) : undefined}>
        {color && starter ? (
          <span className="desk-band" aria-hidden="true">
            <span className="desk-band-photo">
              <PlayerAvatar playerId={starter.playerId} size={64} name={starter.name} team={starter.team} position={starter.position} />
            </span>
          </span>
        ) : null}
        <span className="desk-panel-main">
          <span className="desk-panel-title">{panel.title}</span>
          <span className="desk-panel-line" data-tone={row.state === "winning" || row.state === "won" ? "positive" : undefined}>
            {panel.line}
          </span>
          {row.mine !== null && row.theirs !== null ? (
            <span className="desk-scores" aria-label={`${row.mine} to ${row.theirs}`}>
              <Flash className="desk-score-mine" value={row.mine} />
              <span className="desk-score-theirs">{row.theirs}</span>
            </span>
          ) : null}
        </span>
      </Link>
    </DeskWindow>
  );
}

function PlayersPanel({ panel }: { panel: Extract<DeskPanel, { kind: "players" }> }) {
  return (
    <DeskWindow className="desk-panel-window" testId={`desk-panel-${panel.id}`}>
      <Link href={deskHref(panel.target)} className="desk-panel">
        <span className="desk-panel-title">{panel.title}</span>
        <span className="desk-panel-line">{panel.line}</span>
        <ul className="desk-lines">
          {panel.players.slice(0, 5).map((p) => (
            <li key={p.playerId} className="desk-line">
              <PlayerAvatar playerId={p.playerId} size={28} name={p.name} team={p.team} />
              <span className="desk-line-name">{p.name}</span>
              {p.points !== null ? <Flash className="desk-line-value" value={p.points.toFixed(1)} /> : <span className="desk-line-sub">{p.detail}</span>}
            </li>
          ))}
        </ul>
      </Link>
    </DeskWindow>
  );
}

function GameRow({ g }: { g: DeskGameRow }) {
  const a = teamBlockColor(g.away);
  const b = teamBlockColor(g.home);
  const fade = a && b;
  return (
    <li className="desk-game">
      <span className={`desk-game-row${fade ? " desk-game-fade" : ""}`} style={fade ? ({ ["--team-a" as string]: a, ["--team-b" as string]: b } as React.CSSProperties) : undefined}>
        <span className="desk-game-team" style={a ? { color: teamBlockInk(a) } : undefined}>
          <Logo team={g.away} />
          {g.away}
          {g.awayScore !== null ? <Flash value={g.awayScore} /> : null}
        </span>
        <span className="desk-game-team" style={b ? { color: teamBlockInk(b) } : undefined}>
          {g.homeScore !== null ? <Flash value={g.homeScore} /> : null}
          {g.home}
          <Logo team={g.home} />
        </span>
      </span>
      {g.label ? <span className="desk-game-clock">{g.label}</span> : null}
    </li>
  );
}

function GamesPanel({ panel }: { panel: Extract<DeskPanel, { kind: "games" }> }) {
  return (
    <DeskWindow className="desk-panel-window" testId={`desk-panel-${panel.id}`}>
      <Link href={deskHref(panel.target)} className="desk-panel">
        <span className="desk-panel-title">{panel.title}</span>
        <span className="desk-panel-line">{panel.line}</span>
        <ul className="desk-games">
          {panel.games.map((g) => (
            <GameRow key={g.key} g={g} />
          ))}
        </ul>
      </Link>
    </DeskWindow>
  );
}

function FactPanel({ panel }: { panel: Extract<DeskPanel, { kind: "fact" }> }) {
  return (
    <DeskWindow className="desk-panel-window" testId={`desk-panel-${panel.id}`}>
      <Link href={deskHref(panel.target)} className="desk-panel" aria-label={`${panel.title}, ${panel.fact} ${panel.line}`}>
        <span className="desk-panel-title">{panel.title}</span>
        <span className="desk-panel-fact">{panel.fact}</span>
        <span className="desk-panel-line">{panel.line}</span>
      </Link>
    </DeskWindow>
  );
}

export function DeskPanelView({ panel }: { panel: DeskPanel }) {
  return (
    <div data-column={panel.kind === "league" ? "a" : "b"} className="desk-cell">
      <PanelBody panel={panel} />
    </div>
  );
}

function PanelBody({ panel }: { panel: DeskPanel }) {
  switch (panel.kind) {
    case "league":
      return <LeaguePanel panel={panel} />;
    case "players":
      return <PlayersPanel panel={panel} />;
    case "games":
      return <GamesPanel panel={panel} />;
    default:
      return <FactPanel panel={panel} />;
  }
}
