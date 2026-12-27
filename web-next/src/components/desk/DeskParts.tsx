"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import type { DeskActionItem, DeskIdeaItem, DeskLeagueRow, DeskPlayerOn } from "@/lib/desk";
import { leagueHomePath } from "@/lib/leaguePlatform";
import { leagueSegmentHref } from "@/lib/retiredRoutes";

import "./desk.css";

const ROUTE_SEGMENT = { matchup: "matchup", waivers: "waivers", trade_hub: "trade-hub" } as const;

export function Chevron() {
  return (
    <svg className="desk-chevron" width="8" height="14" viewBox="0 0 8 14" fill="none" aria-hidden="true">
      <path d="M1 1l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DeskSection({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section aria-label={title} data-testid={testId} className="desk-fade">
      <h2 className="desk-section-title">{title}</h2>
      {children}
    </section>
  );
}

export function DeskList({ children }: { children: ReactNode }) {
  return <div className="desk-list">{children}</div>;
}

/** A league: name, Winning/Losing/Tied/Tonight, both scores or the kickoff time. A failed league is its own row with Try again. */
export function LeagueRow({ row, onRetry }: { row: DeskLeagueRow; onRetry?: (leagueId: string) => void }) {
  const tone = row.state === "winning" || row.state === "won" ? "positive" : undefined;
  const sub = [row.label, row.detail].filter(Boolean);
  const body = (
    <>
      <span className="desk-row-main">
        <span className="desk-row-title">{row.name}</span>
        <span className="desk-row-sub" data-tone={tone}>
          {row.failed ? row.label : sub.join(", ")}
        </span>
      </span>
      {row.mine !== null && row.theirs !== null ? (
        <span className="desk-scores">
          <span className="desk-score-mine">{row.mine}</span>
          <span className="desk-score-theirs">{row.theirs}</span>
        </span>
      ) : row.kickoff ? (
        <span className="desk-kickoff">{row.kickoff}</span>
      ) : null}
    </>
  );
  if (row.failed) {
    return (
      <div className="desk-row" data-testid="desk-league-row" data-state={row.state}>
        {body}
        <button type="button" className="desk-retry" onClick={() => onRetry?.(row.leagueId)} aria-label={`Try ${row.name} again`}>
          Try again
        </button>
      </div>
    );
  }
  if (!row.opens) {
    return (
      <div className="desk-row" data-testid="desk-league-row" data-state={row.state}>
        {body}
      </div>
    );
  }
  return (
    <Link className="desk-row" data-testid="desk-league-row" data-state={row.state} href={leagueHomePath(row.leagueId, row.name)}>
      {body}
      {row.mine === null && !row.kickoff ? <Chevron /> : null}
    </Link>
  );
}

export function ActionRow({ item }: { item: DeskActionItem }) {
  return (
    <Link className="desk-row" data-testid="desk-action-row" href={leagueSegmentHref(ROUTE_SEGMENT[item.route], item.leagueId, item.leagueName)}>
      {item.playerId ? <PlayerAvatar playerId={item.playerId} size={40} /> : null}
      <span className="desk-row-main">
        <span className="desk-row-title">{item.headline}</span>
        <span className="desk-row-sub">{item.leagueName}</span>
      </span>
      <Chevron />
    </Link>
  );
}

export function IdeaRow({ item, segment }: { item: DeskIdeaItem; segment: "trade-hub" | "waivers" | "dashboard" }) {
  return (
    <Link className="desk-row" href={leagueSegmentHref(segment, item.leagueId, item.leagueName)}>
      {item.playerId ? <PlayerAvatar playerId={item.playerId} size={40} /> : null}
      <span className="desk-row-main">
        <span className="desk-row-title">{item.title}</span>
        <span className="desk-row-sub">{item.detail}</span>
      </span>
      <Chevron />
    </Link>
  );
}

export function PlayersOnNow({ players }: { players: DeskPlayerOn[] }) {
  return (
    <ul className="desk-avatars" aria-label="Players on now">
      {players.map((p) => (
        <li key={p.playerId} className="desk-avatar" title={p.detail}>
          <PlayerAvatar playerId={p.playerId} size={56} name={p.name} />
          <span>{p.name}</span>
          <span className="desk-row-sub">{p.detail}</span>
        </li>
      ))}
    </ul>
  );
}

export function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" data-testid="desk-skeleton">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="desk-skel" />
      ))}
    </div>
  );
}

export function DestinationRow({ title, subtitle, href, onPress }: { title: string; subtitle?: string; href?: string; onPress?: () => void }) {
  const inner = (
    <>
      <span className="desk-row-main">
        <span className="desk-row-title">{title}</span>
        {subtitle ? <span className="desk-row-sub">{subtitle}</span> : null}
      </span>
      <Chevron />
    </>
  );
  if (href) {
    return (
      <Link className="desk-row" href={href}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className="desk-row" onClick={onPress}>
      {inner}
    </button>
  );
}
