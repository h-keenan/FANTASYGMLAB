"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { TeamNameLink } from "@/components/TeamNameLink";
import { SwingPlayers } from "@/components/ui/MatchupModule";
import { Collapse } from "@/components/ui/Presence";
import { TickNumber } from "@/components/TickNumber";
import { ToneBadge } from "@/components/ToneBadge";
import type { MatchupResponse } from "@/lib/api";
import { matchupSwingPlayers, swingInputsFromMatchup } from "@/lib/matchupModules";
import { BENTO_HERO_HEIGHT } from "@/lib/todayBento";
import type { TeamStatusMatchup } from "@/lib/teamStatus";
import { todayMatchupRing } from "@/lib/todayView";

// Today never draws a verdict red: a trailing score or a long shot is amber (lib/todayView.ts todayMatchupRing).
const TONE = { success: "var(--color-success)", accent: "var(--color-accent)", warning: "var(--color-warning)", muted: "var(--color-text-muted)" } as const;

/** One side of the hero: avatar over name (the shared team tap target, so a tap opens the team sheet), then the record. */
function HeroTeam({ name, shown, avatar, record, rosterId, ownerName, leagueId, leagueName, you }: { name: string; shown: string; avatar: string | null; record: string | null; rosterId: string | null; ownerName?: string | null; leagueId: string; leagueName: string; you?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col items-center text-center" style={{ width: "100%" }} data-testid={you ? "today-matchup-me" : "today-matchup-opponent"}>
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={rosterId} name={name} avatarUrl={avatar} ownerName={ownerName} showAvatar avatarSize={52} ringColor={you ? "var(--color-accent)" : "var(--color-border)"} className="max-w-full flex-col gap-0.5 text-center text-sm font-bold no-underline min-[420px]:text-base">
        <span className="block max-w-full text-center [overflow-wrap:break-word] [text-wrap:balance] [hyphens:none]" title={name}>{shown}</span>
      </TeamNameLink>
      <span className="h-4 text-xs leading-4" style={{ color: "var(--color-text-muted)" }}>{record ?? ""}</span>
    </span>
  );
}

/**
 * Today's matchup hero (approved bento mockup): "WK 12 · LIVE", both teams (avatar, name, record) around the two big scores, a
 * "13% to win" chip, a thin win bar and the one best-move line. Fixed height (`BENTO_HERO_HEIGHT`, the loading skeleton's too).
 * Tapping the top opens the detail (the swing players on each side, with avatars) and a link to the full Matchup page; it is the
 * ONE place Today states the score and the win chance. No red: trailing / long shots are amber. Mobile twin:
 * components/TodayMatchupCard.tsx.
 */
export function TodayMatchupCard({ line, matchup, href, move, leagueId, leagueName }: { leagueId: string; leagueName: string; line: TeamStatusMatchup; matchup: MatchupResponse | null; href: string; /** The single best move for this matchup (lib/todayView.ts todayMatchupMove) and where it opens: the lineup planner on that swap. `undefined`: no move line at all; `null`: the muted "no better move" line. */ move?: { text: string; href: string } | null }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const ring = todayMatchupRing(line);
  const swing =
    matchup?.my_team && matchup.opponent
      ? matchupSwingPlayers(swingInputsFromMatchup(matchup.my_team, matchup.opponent).inputs, matchup.opponent.team_name)
      : [];
  const color = TONE[ring.tone];
  const kicker = [ring.week, line.stateLabel ? line.stateLabel.toUpperCase() : null].filter(Boolean).join(" · ");
  return (
    <section className="glass-surface glass-surface--primary flex flex-col gap-2 p-3.5" style={{ minHeight: BENTO_HERO_HEIGHT }} data-testid="today-matchup">
      <span className="flex min-w-0 items-center justify-center gap-2">
        <span className="truncate text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }} data-testid="today-matchup-kicker">
          {kicker}
        </span>
        {ring.chip ? <ToneBadge label={ring.chip.label} color={TONE[ring.chip.tone]} size="xs" testId="today-matchup-chip" /> : null}
      </span>
      <span className="grid w-full items-start gap-1" style={{ gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)" }} data-testid="today-matchup-teams">
        <HeroTeam name={line.myName} shown="You" avatar={line.myAvatar} record={line.myRecord} rosterId={matchup?.my_team?.roster_id ?? null} ownerName={matchup?.my_team?.owner_name} leagueId={leagueId} leagueName={leagueName} you />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join(". ")}
          data-testid="today-matchup-toggle"
          className="flex shrink-0 flex-col items-center gap-1.5 pt-1.5 text-center"
          style={{ color: "inherit", minHeight: "var(--touch-target-min)" }}
        >
          {ring.mine != null ? (
            <span className="flex items-baseline gap-1.5 tabular-nums" data-testid="today-matchup-score">
              <TickNumber value={Number(ring.mine)} className="hero-numeral text-2xl font-extrabold leading-none min-[420px]:text-3xl" />
              <span className="text-sm font-bold" style={{ color: "var(--color-text-muted)" }}>vs</span>
              <TickNumber value={Number(ring.theirs)} className="hero-numeral text-2xl font-extrabold leading-none min-[420px]:text-3xl" />
            </span>
          ) : (
            <span className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="today-matchup-score">Score not available yet</span>
          )}
          {ring.winLabel ? <ToneBadge label={ring.winLabel} display={ring.pct != null ? <><TickNumber value={ring.pct} decimals={0} />{"% to win"}</> : undefined} color={color} testId="today-matchup-win" /> : <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Win chance not modeled</span>}
        </button>
        <HeroTeam name={line.opponentName} shown={line.opponentName} avatar={line.opponentAvatar} record={line.opponentRecord} rosterId={matchup?.opponent?.roster_id ?? null} ownerName={matchup?.opponent?.owner_name} leagueId={leagueId} leagueName={leagueName} />
      </span>
      <span className="block w-full overflow-hidden" style={{ height: 6, borderRadius: "var(--radius-pill)", background: "var(--color-surface-raised)" }} role="img" aria-label={ring.pct != null ? `Win chance ${ring.pct}%` : "Win chance not modeled"} data-testid="today-matchup-bar" data-pct={ring.pct ?? ""}>
        {ring.pct != null ? <span className="block h-full" style={{ width: `${Math.max(2, Math.min(100, ring.pct))}%`, borderRadius: "var(--radius-pill)", background: color }} /> : null}
      </span>
      {move ? (
        <Link href={move.href} aria-label={`Best move: ${move.text}. Open the lineup`} className="flex items-center gap-2 text-sm" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)", textDecoration: "none" }} data-testid="today-matchup-move">
          <span className="line-clamp-2 min-w-0 flex-1">
            Best move: <strong style={{ color: "var(--color-text-primary)" }}>{move.text}</strong>
          </span>
          <span aria-hidden="true" data-row-arrow style={{ color: "var(--color-accent)" }}>&rarr;</span>
        </Link>
      ) : move === null ? (
        <span className="flex items-center text-sm" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-muted)" }} data-testid="today-matchup-nomove">
          No better lineup move right now
        </span>
      ) : null}
      <Collapse open={open} id={bodyId}>
        <div className="flex flex-col gap-2 pt-1">
          <SwingPlayers swing={swing} />
          <Link href={href} className="tap-link self-start text-sm font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)", display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
            Open matchup →
          </Link>
        </div>
      </Collapse>
    </section>
  );
}
