"use client";

import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";

import { TeamNameLink } from "@/components/TeamNameLink";
import { SwingPlayers } from "@/components/ui/MatchupModule";
import { Collapse } from "@/components/ui/Presence";
import { Surface, ButtonLink } from "@/components/ui/kit";
import { TickNumber } from "@/components/TickNumber";
import { ToneBadge } from "@/components/ToneBadge";
import type { MatchupResponse } from "@/lib/api";
import { matchupSwingPlayers, swingInputsFromMatchup } from "@/lib/matchupModules";
import { BENTO_HERO_HEIGHT } from "@/lib/todayBento";
import type { TeamStatusMatchup } from "@/lib/teamStatus";
import { todayMatchupRing } from "@/lib/todayView";
import { todayBigNumbers, type DayBigSide } from "@/lib/todayDay";
import { Icon } from "@/components/ui/Icon";

// Today never draws a verdict red: a trailing score or a long shot is amber (lib/todayView.ts todayMatchupRing).
const TONE = { success: "var(--color-success)", accent: "var(--color-accent)", warning: "var(--color-warning)", muted: "var(--color-text-muted)" } as const;

/** One side of the hero: avatar over name (the shared team tap target, so a tap opens the team sheet), then the record. */
function HeroTeam({ name, shown, avatar, record, rosterId, ownerName, leagueId, leagueName, you, big }: { big?: DayBigSide; name: string; shown: string; avatar: string | null; record: string | null; rosterId: string | null; ownerName?: string | null; leagueId: string; leagueName: string; you?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col items-center text-center" style={{ width: "100%" }} data-testid={you ? "today-matchup-me" : "today-matchup-opponent"}>
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={rosterId} name={name} avatarUrl={avatar} ownerName={ownerName} showAvatar avatarSize={52} ringColor="var(--color-border-strong)" className="max-w-full flex-col gap-0.5 text-center text-sm font-bold no-underline min-[420px]:text-base">
        <span className="block max-w-full text-center [overflow-wrap:break-word] [text-wrap:balance] [hyphens:none]" title={name}>{shown}</span>
      </TeamNameLink>
      <span className="h-4 text-xs leading-4" style={{ color: "var(--color-text-muted)" }}>{record ?? ""}</span>
      {big?.big != null ? (
        <span className="mt-2 flex flex-col items-center" data-testid={you ? "today-big-me" : "today-big-opponent"}>
          <TickNumber value={Number(big.big)} className="tabular-nums font-bold" style={{ fontSize: "var(--text-display)", lineHeight: 1 }} />
          {big.sub ? <span className="text-caption" style={{ color: "var(--color-text-secondary)" }}>{big.sub}</span> : null}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Today's matchup hero (approved bento mockup): "Week 12 · Live", both teams (avatar, name, record) around the two big scores, a
 * "13% to win" chip, a thin win bar and the one best-move line. Sizes to its content on a phone (no minimum, so no dead block under the win bar); desktop keeps `BENTO_HERO_HEIGHT` as a floor. The loading skeleton holds `BENTO_HERO_PHONE_HEIGHT`.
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
  const total = ring.mine != null && ring.theirs != null ? Number(ring.mine) + Number(ring.theirs) : 0;
  const split = total > 0 ? Math.max(4, Math.min(96, (Number(ring.mine) / total) * 100)) : null;
  const bigNumbers = todayBigNumbers({ myProjected: line.myProjected, opponentProjected: line.opponentProjected, live: line.live, beforeKickoff: line.beforeKickoff });
  const kicker = [ring.week, line.stateLabel ?? null].filter(Boolean).join(" · ");
  return (
    <Surface className="today-hero flex flex-col gap-2 lg:min-h-[var(--hero-min-height)]" padding="lg" style={{ "--hero-min-height": `${BENTO_HERO_HEIGHT}px` } as CSSProperties} testId="today-matchup">
      <span className="flex min-w-0 items-center justify-center gap-2">
        <span className="text-caption font-bold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }} data-testid="today-matchup-kicker">
          {kicker}
        </span>
        {ring.chip ? <ToneBadge label={ring.chip.label} color={TONE[ring.chip.tone]} size="xs" testId="today-matchup-chip" /> : null}
      </span>
      <span className="grid w-full items-start gap-1" style={{ gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)" }} data-testid="today-matchup-teams">
        <HeroTeam name={line.myName} shown="You" avatar={line.myAvatar} record={line.myRecord} rosterId={matchup?.my_team?.roster_id ?? null} ownerName={matchup?.my_team?.owner_name} leagueId={leagueId} leagueName={leagueName} you big={bigNumbers.me} />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join(". ")}
          data-testid="today-matchup-toggle"
          className="flex shrink-0 flex-col items-center gap-2 pt-1 text-center"
          style={{ color: "inherit", minHeight: "var(--touch-target-min)" }}
        >
          <span className="text-sm font-bold" style={{ color: "var(--color-text-muted)" }} data-testid="today-matchup-score">
            {bigNumbers.me.big == null && bigNumbers.them.big == null ? (ring.beforeKickoff ? "Games have not started" : "Score not available yet") : "vs"}
          </span>
          {ring.winLabel ? <ToneBadge label={ring.winLabel} display={ring.pct != null ? <><TickNumber value={ring.pct} decimals={0} />{"% to win"}</> : undefined} color={color} testId="today-matchup-win" /> : <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Win chance not modeled</span>}
          <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-up" : "chevron-down"} size="sm" /></span>
        </button>
        <HeroTeam name={line.opponentName} shown={line.opponentName} avatar={line.opponentAvatar} record={line.opponentRecord} rosterId={matchup?.opponent?.roster_id ?? null} ownerName={matchup?.opponent?.owner_name} leagueId={leagueId} leagueName={leagueName} big={bigNumbers.them} />
      </span>
      <span className="block w-full overflow-hidden lg:hidden" style={{ height: 6, borderRadius: "var(--radius-pill)", background: "var(--color-surface-raised)" }} role="img" aria-label={ring.pct != null ? `Win chance ${ring.pct}%` : "Win chance not modeled"} data-testid="today-matchup-bar" data-pct={ring.pct ?? ""}>
        {ring.pct != null ? <span className="block h-full" style={{ width: `${Math.max(2, Math.min(100, ring.pct))}%`, borderRadius: "var(--radius-pill)", background: color }} /> : null}
      </span>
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
      {/* Desktop (1024+): the model's two projected totals on one bar, and the best move as a strip with its action. No time series
          exists for the win chance (the matchup read is a single point in time), so nothing is drawn as a trend. */}
      {split != null ? (
        <span className="today-hero-desktop flex-col gap-1" data-testid="today-matchup-range">
          <span className="flex items-center justify-between text-caption font-bold tabular-nums" style={{ color: "var(--color-text-secondary)" }}>
            <span>You {ring.mine}</span>
            <span style={{ color: "var(--color-text-muted)" }}>{ring.scoreCaption ?? "projected"}</span>
            <span>{ring.theirs} {line.opponentName}</span>
          </span>
          <span className="relative block w-full" style={{ height: 8, borderRadius: "var(--radius-pill)", background: "var(--color-surface-raised)", overflow: "hidden" }} role="img" aria-label={`${ring.scoreCaption ?? "projected"} ${ring.mine} to ${ring.theirs}`} data-testid="today-matchup-range-bar" data-split={Math.round(split)}>
            <span className="block h-full" style={{ width: `${split}%`, borderRadius: "var(--radius-pill)", background: color, opacity: 0.85 }} />
            <span aria-hidden="true" className="absolute top-0 h-full" style={{ left: "50%", width: 2, background: "var(--color-text-muted)", opacity: 0.6 }} />
          </span>
        </span>
      ) : null}
      {move ? (
        <span className="today-hero-desktop items-center gap-3 rounded-[var(--radius-card,12px)] px-3 py-2" style={{ background: "color-mix(in srgb, var(--color-success) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--color-success) 28%, var(--glass-border, var(--color-border)))" }} data-testid="today-matchup-best-move">
          <span className="min-w-0 flex-1 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            Best move: <strong style={{ color: "var(--color-text-primary)" }}>{move.text}</strong>
          </span>
          <ButtonLink href={move.href} size="sm" aria-label={`Set lineup: ${move.text}`} data-testid="today-matchup-set-lineup" className="shrink-0">
            Set lineup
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
