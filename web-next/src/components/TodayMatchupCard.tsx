"use client";

import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";

import { TeamNameLink } from "@/components/TeamNameLink";
import { SwingPlayers } from "@/components/ui/MatchupModule";
import { Collapse } from "@/components/ui/Presence";
import { Surface, ButtonLink } from "@/components/ui/kit";
import { ScoreCard, type ScoreCardSide } from "@/components/ui/ScoreCard";
import type { MatchupResponse } from "@/lib/api";
import { matchupSwingPlayers, swingInputsFromMatchup } from "@/lib/matchupModules";
import { TODAY_COPY } from "@/lib/todayHeroView";
import { BENTO_HERO_HEIGHT } from "@/lib/todayBento";
import type { TeamStatusMatchup } from "@/lib/teamStatus";
import { scoreCardView } from "@/lib/scoreCard";
import { todayMatchupRing, todayScoreCardInput } from "@/lib/todayView";
import { Icon } from "@/components/ui/Icon";

/** One side's tap targets: the crest and the name (with the record) both open the team sheet (the shared TeamNameLink). */
function sideOf({ name, shown, avatar, record, rosterId, ownerName, leagueId, leagueName, you }: { name: string; shown: string; avatar: string | null; record: string | null; rosterId: string | null; ownerName?: string | null; leagueId: string; leagueName: string; you?: boolean }): ScoreCardSide {
  return {
    name: shown,
    record,
    crest: (size) => <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={rosterId} name={name} avatarUrl={avatar} ownerName={ownerName} avatarOnly avatarSize={size} ringColor={you ? "var(--color-accent)" : "var(--color-border)"} />,
    wrapName: (content) => (
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={rosterId} name={name} ownerName={ownerName} className={`max-w-full no-underline! ${you ? "" : "justify-end text-right"}`}>
        {content}
      </TeamNameLink>
    ),
  };
}

/**
 * Today's matchup hero (approved bento mockup): "WK 12 · LIVE", both teams (avatar, name, record) around the two big scores, a
 * "13% to win" chip, a thin win bar and the one best-move line. Sizes to its content on a phone (no minimum, so no dead block under the win bar); desktop keeps `BENTO_HERO_HEIGHT` as a floor. The loading skeleton holds `BENTO_HERO_PHONE_HEIGHT`.
 * Tapping the top opens the detail (the swing players on each side, with avatars) and a link to the full Matchup page; it is the
 * ONE place Today states the score and the win chance. No red: trailing / long shots are amber. Mobile twin:
 * components/TodayMatchupCard.tsx.
 */
export function TodayMatchupCard({ line, matchup, href, move, leagueId, leagueName }: { leagueId: string; leagueName: string; line: TeamStatusMatchup; matchup: MatchupResponse | null; href: string; /** The single best move for this matchup (lib/todayView.ts todayMatchupMove) and where it opens: the lineup planner on that swap. `undefined`: no move line at all; `null`: the muted "no better move" line. */ move?: { text: string; href: string } | null }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const ring = todayMatchupRing(line);
  const view = scoreCardView(todayScoreCardInput(line));
  const swing =
    matchup?.my_team && matchup.opponent
      ? matchupSwingPlayers(swingInputsFromMatchup(matchup.my_team, matchup.opponent).inputs, matchup.opponent.team_name)
      : [];
  return (
    <Surface className="today-hero flex flex-col gap-2 lg:min-h-[var(--hero-min-height)]" padding="lg" style={{ "--hero-min-height": `${BENTO_HERO_HEIGHT}px` } as CSSProperties} testId="today-matchup">
      <ScoreCard
        view={view}
        mine={sideOf({ name: line.myName, shown: "You", avatar: line.myAvatar, record: line.myRecord, rosterId: matchup?.my_team?.roster_id ?? null, ownerName: matchup?.my_team?.owner_name, leagueId, leagueName, you: true })}
        theirs={sideOf({ name: line.opponentName, shown: line.opponentName, avatar: line.opponentAvatar, record: line.opponentRecord, rosterId: matchup?.opponent?.roster_id ?? null, ownerName: matchup?.opponent?.owner_name, leagueId, leagueName })}
        emptyText={ring.beforeKickoff ? "Games have not started" : "Score not available yet"}
        noWinText="Win chance not modeled"
        expanded={open}
        onToggle={() => setOpen((v) => !v)}
        controls={bodyId}
        ids={{ root: "today-matchup-card", mine: "today-matchup-me", theirs: "today-matchup-opponent", score: "today-matchup-score", oppScore: "today-matchup-opp-score", bar: "today-matchup-bar", win: "today-matchup-win", toggle: "today-matchup-toggle", week: "today-matchup-kicker", status: "today-matchup-status" }}
      />
      {move ? (
        <Link href={move.href} aria-label={`Best move: ${move.text}. Open the lineup`} className="flex items-center gap-2 text-sm lg:hidden" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)", textDecoration: "none" }} data-testid="today-matchup-move">
          <span className="min-w-0 flex-1">
            Best move: <strong style={{ color: "var(--color-text-primary)" }}>{move.text}</strong>
          </span>
          <span aria-hidden="true" data-row-arrow style={{ color: "var(--color-accent)" }}><Icon name="arrow-right" size="md" /></span>
        </Link>
      ) : move === null ? (
        <span className="flex items-center text-sm lg:hidden" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-muted)" }} data-testid="today-matchup-nomove">
          No better lineup move right now
        </span>
      ) : null}
      {move ? (
        <span className="today-hero-desktop items-center gap-3 rounded-[var(--radius-card,12px)] px-3 py-2" style={{ background: "color-mix(in srgb, var(--color-success) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--color-success) 28%, var(--glass-border, var(--color-border)))" }} data-testid="today-matchup-best-move">
          <span className="min-w-0 flex-1 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            Best move: <strong style={{ color: "var(--color-text-primary)" }}>{move.text}</strong>
          </span>
          <ButtonLink href={move.href} size="sm" aria-label={`${TODAY_COPY.setLineup}: ${move.text}`} data-testid="today-matchup-set-lineup" className="shrink-0">
            {TODAY_COPY.setLineup}
          </ButtonLink>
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
    </Surface>
  );
}
