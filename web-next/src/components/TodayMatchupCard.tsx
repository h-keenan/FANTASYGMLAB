"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { TeamNameLink } from "@/components/TeamNameLink";
import { SwingPlayers } from "@/components/ui/MatchupModule";
import { Collapse } from "@/components/ui/Presence";
import { ButtonLink } from "@/components/ui/kit";
import { TickNumber } from "@/components/TickNumber";
import type { MatchupResponse } from "@/lib/api";
import { matchupSwingPlayers, swingInputsFromMatchup } from "@/lib/matchupModules";
import type { TeamStatusMatchup } from "@/lib/teamStatus";
import { todayMatchupRing } from "@/lib/todayView";
import { todayBigNumbers, type DayBigSide } from "@/lib/todayDay";
import { Icon } from "@/components/ui/Icon";

/** One side of the matchup: the name, the record, then the large number and what sits under it. Plain text, no avatar and no ring. */
function HeroTeam({ name, shown, record, rosterId, ownerName, leagueId, leagueName, you, big, align }: { big?: DayBigSide; name: string; shown: string; record: string | null; rosterId: string | null; ownerName?: string | null; leagueId: string; leagueName: string; you?: boolean; align: "left" | "right" }) {
  return (
    <span className={`flex min-w-0 flex-col ${align === "right" ? "items-end text-right" : "items-start text-left"}`} data-testid={you ? "today-matchup-me" : "today-matchup-opponent"}>
      <TeamNameLink plain leagueId={leagueId} leagueName={leagueName} rosterId={rosterId} name={name} ownerName={ownerName} className="max-w-full text-body font-semibold no-underline">
        <span className="block max-w-full [overflow-wrap:break-word] [text-wrap:balance] [hyphens:none]" title={name}>{shown}</span>
      </TeamNameLink>
      {record ? <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{record}</span> : null}
      {big?.big != null ? (
        <span className={`mt-1 flex flex-col ${align === "right" ? "items-end" : "items-start"}`} data-testid={you ? "today-big-me" : "today-big-opponent"}>
          <TickNumber value={Number(big.big)} className="tabular-nums font-bold" style={{ fontSize: "var(--text-display)", lineHeight: 1 }} />
          {big.sub ? <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{big.sub}</span> : null}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Today's matchup (Apple dark, open section, no card): both teams with the two big scores, then two plain lines of text under
 * them ("Leading by 8.7", "62% to win"), then the one best-move line. It is the ONE place Today states the score and the win chance.
 * Tapping the lines opens the swing players on each side and a link to the full Matchup page. Green only when leading; a trailing
 * score or a long shot is plain secondary text (never red). Mobile twin: components/TodayMatchupCard.tsx.
 */
export function TodayMatchupCard({ line, matchup, href, move, leagueId, leagueName }: { leagueId: string; leagueName: string; line: TeamStatusMatchup; matchup: MatchupResponse | null; href: string; /** The single best move for this matchup (lib/todayView.ts todayMatchupMove) and where it opens: the lineup planner on that swap. `undefined`: no move line at all; `null`: the muted "no better move" line. */ move?: { text: string; href: string } | null }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const ring = todayMatchupRing(line);
  const swing =
    matchup?.my_team && matchup.opponent
      ? matchupSwingPlayers(swingInputsFromMatchup(matchup.my_team, matchup.opponent).inputs, matchup.opponent.team_name)
      : [];
  const bigNumbers = todayBigNumbers({ myProjected: line.myProjected, opponentProjected: line.opponentProjected, live: line.live, beforeKickoff: line.beforeKickoff });
  const kicker = [ring.week, `vs ${line.opponentName}`, line.stateLabel ?? null].filter(Boolean).join(" \u00B7 ");
  const leading = ring.chip?.tone === "success";
  const noScore = bigNumbers.me.big == null && bigNumbers.them.big == null;
  return (
    <section className="today-hero flex flex-col gap-3" data-testid="today-matchup">
      <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="today-matchup-kicker">{kicker}</p>
      <span className="grid w-full items-start gap-4" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }} data-testid="today-matchup-teams">
        <HeroTeam name={line.myName} shown="You" record={line.myRecord} rosterId={matchup?.my_team?.roster_id ?? null} ownerName={matchup?.my_team?.owner_name} leagueId={leagueId} leagueName={leagueName} you big={bigNumbers.me} align="left" />
        <HeroTeam name={line.opponentName} shown={line.opponentName} record={line.opponentRecord} rosterId={matchup?.opponent?.roster_id ?? null} ownerName={matchup?.opponent?.owner_name} leagueId={leagueId} leagueName={leagueName} big={bigNumbers.them} align="right" />
      </span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join(". ")}
        data-testid="today-matchup-toggle"
        data-pct={ring.pct ?? ""}
        className="flex w-full items-center gap-2 text-left text-body"
        style={{ color: "inherit", minHeight: "var(--touch-target-min)" }}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0">
          {noScore ? (
            <span style={{ color: "var(--color-text-secondary)" }} data-testid="today-matchup-score">{ring.beforeKickoff ? "Games have not started" : "Score not available yet"}</span>
          ) : null}
          {ring.chip ? (
            <span className="font-semibold" style={{ color: leading ? "var(--color-success)" : "var(--color-text-primary)" }} data-testid="today-matchup-chip">{ring.chip.label}</span>
          ) : null}
          {ring.winLabel ? (
            <span style={{ color: "var(--color-text-secondary)" }} data-testid="today-matchup-win">{ring.pct != null ? <><TickNumber value={ring.pct} decimals={0} />{"% to win"}</> : ring.winLabel}</span>
          ) : (
            <span style={{ color: "var(--color-text-secondary)" }}>Win chance not modeled</span>
          )}
        </span>
        <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-up" : "chevron-down"} size="sm" /></span>
      </button>
      {move ? (
        <Link href={move.href} aria-label={`Best move: ${move.text}. Open the lineup`} className="flex items-center gap-2 text-body-sm" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)", textDecoration: "none" }} data-testid="today-matchup-move">
          <span className="min-w-0 flex-1">
            Best move: <strong style={{ color: "var(--color-text-primary)" }}>{move.text}</strong>
          </span>
          <span aria-hidden="true" data-row-arrow style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
        </Link>
      ) : move === null ? (
        <span className="flex items-center text-body-sm" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-muted)" }} data-testid="today-matchup-nomove">
          No better lineup move right now
        </span>
      ) : null}
      <Collapse open={open} id={bodyId}>
        <div className="flex flex-col gap-2 pt-1">
          <SwingPlayers swing={swing} />
          <ButtonLink href={href} variant="ghost" data-testid="today-matchup-open">
            Open matchup <Icon name="arrow-right" size="sm" />
          </ButtonLink>
        </div>
      </Collapse>
    </section>
  );
}
