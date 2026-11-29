"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { ToneBadge } from "@/components/ToneBadge";
import { matchupTickerParts, type MatchupCardModel, type MatchupSwingPlayer } from "@/lib/matchupModules";
import { compactSummaryText } from "@/lib/compactModule";
import { playerSurname } from "@/lib/playerNameDisplay";
import { feedAgeLabel, feedPointsLabel } from "@/lib/liveFeed";
import { quietLabel, type LiveGame, type LivePlay } from "@/lib/matchupLive";
import { Collapse } from "@/components/ui/Presence";
import { EXPAND_ROW_MIN_HEIGHT, ExpandHeaderFace, ExpandPanel } from "@/components/ui/ExpandHeader";
import type { CompactTone } from "@/lib/compactModule";
import type { TabIconName } from "@/lib/tabIcons";

/**
 * THE matchup module (docs/ui-patterns.md, "Matchup hero and ticker"). One model (`matchupCardModel`), two forms:
 *   MatchupHeroCard  the page form (Matchup page, Fantasy Sim Home): week + live state, win chance chip, both scores,
 *                    the win bar, a projection / players-left line and two swing players with avatars (the widest
 *                    projection range still to play on each side). Tapping a swing player opens the player peek.
 *   MatchupTicker    the compact form for stacks: "WK 7 · You 112.4 - 98.1 Mike · 71%", one tap to the Matchup page.
 * Cyan / neutral glass only, gold never. Mobile twin: mobile/src/components/MatchupModule.tsx.
 */

const TONE = { success: "var(--color-success)", warning: "var(--color-warning)", danger: "var(--color-danger)", accent: "var(--color-accent)" } as const;

/** The widest-range player still to play on each side, with avatars; tapping one opens the player peek. Shared by the Matchup hero and Today's matchup card. */
export function SwingPlayers({ swing, onOpenPlayer }: { swing: MatchupSwingPlayer[]; onOpenPlayer?: (player: MatchupSwingPlayer) => void }) {
  return (
    <>
      {swing.length > 0 ? (
        <div className="flex flex-col gap-1 pt-1" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="matchup-swing">
          <span className="pt-2 text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            Swing players
          </span>
          <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0">
            {swing.map((p) => {
              const body = (
                <>
                  <PlayerAvatar playerId={p.playerId} tier={p.tier} size={36} name={p.name} position={p.position} team={p.team} />
                  <span className="flex min-w-0 flex-col text-left">
                    <span className="flex flex-wrap items-center gap-x-1">
                      <span className="min-w-0 break-words text-sm font-bold">{playerSurname(p.name) || p.name}</span>
                      {p.position ? <PositionBadge position={p.position} /> : null}
                    </span>
                    <span className="text-xs font-bold" style={{ color: p.side === "mine" ? "var(--color-accent)" : "var(--color-text-secondary)" }}>
                      {p.label}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={p.key} className="min-w-0" data-testid="matchup-swing-player">
                  {onOpenPlayer ? (
                    <button type="button" className="flex w-full items-center gap-2" style={{ minHeight: "var(--touch-target-min)", color: "inherit" }} aria-label={`${p.name}, ${p.label}. Open player`} onClick={() => onOpenPlayer(p)}>
                      {body}
                    </button>
                  ) : (
                    <PlayerTap player={{ id: p.playerId, name: p.name, position: p.position, tier: p.tier }} className="flex w-full items-center gap-2">
                      {body}
                    </PlayerTap>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/** What the live sections read; built by the page (see MatchupContent / MatchupScreen). */
export interface MatchupLiveSections {
  /** A real game is in progress right now. */
  live: boolean;
  games: LiveGame[];
  plays: LivePlay[];
  /** Age in seconds of the data on screen (drives "last checked Xs ago"). */
  ageSeconds: number | null;
  /** "Proj final 118.4 - 109.2 · 3 players left" (the model detail). */
  projectedLine: string | null;
  /** Projected totals per side, for the Projected finals section. */
  projected: { mine: string; opponent: string } | null;
  /** Starters still to play (both sides); the Games row's value chip. */
  playersLeft?: number | null;
}

function SectionRow({ id, title, icon, tone, summary, value, valueTone, children, defaultOpen = false }: { id: string; title: string; icon: TabIconName; tone?: CompactTone; summary: string; value?: string | null; valueTone?: CompactTone; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid={`matchup-section-${id}`}>
      <button
        type="button"
        className="flex w-full items-center gap-3 text-left"
        style={{ color: "inherit", minHeight: EXPAND_ROW_MIN_HEIGHT }}
        aria-expanded={open}
        aria-controls={`matchup-section-body-${id}`}
        aria-label={`${title}: ${summary}${value ? `, ${value}` : ""}. ${open ? "Collapse" : "Expand"}`}
        onClick={() => setOpen((v) => !v)}
        data-testid={`matchup-section-${id}-toggle`}
      >
        <ExpandHeaderFace icon={icon} tone={tone} title={title} summary={summary} value={value} valueTone={valueTone} open={open} />
      </button>
      <Collapse open={open}>
        <div id={`matchup-section-body-${id}`} className="pb-2">
          <ExpandPanel tone={tone}>{children}</ExpandPanel>
        </div>
      </Collapse>
    </div>
  );
}

function signedMargin(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  return Math.abs(n) < 0.05 ? "Even" : `${n > 0 ? "+" : "-"}${Math.abs(n).toFixed(1)}`;
}

/**
 * Compact, tap-to-expand sections inside the top Matchup module (score header stays above): Win odds, Projected finals,
 * Games (real clock) and Plays (server big plays + client-derived feed, one list). Replaces the separate big-play line
 * and Live feed card. Green only when a play is for you; the opponent's is neutral, never red. Mobile twin:
 * mobile/src/components/MatchupModule.tsx.
 */
export function MatchupLiveSectionsView({ model, sections, mineName, opponentName }: { model: MatchupCardModel; sections: MatchupLiveSections; mineName: string; opponentName: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const { plays, games } = sections;
  const realPlays = plays.filter((p) => !p.soFar);
  const liveClock = games.find((g) => g.live)?.clock ?? null;
  const projectedMargin = sections.projected ? signedMargin(Number(sections.projected.mine) - Number(sections.projected.opponent)) : null;
  const playsSummary = plays.length === 0 ? quietLabel(sections.ageSeconds) : realPlays.length > 0 ? `${playerSurname(realPlays[0].name) || realPlays[0].name} · ${realPlays[0].detail}` : `${plays.length} so far`;
  return (
    <div className="flex flex-col" data-testid="matchup-live-sections">
      {model.win ? (
        <SectionRow id="odds" title="Win odds" icon="odds" tone="accent" summary={model.win.word} value={`${model.win.pct}%`} valueTone={model.win.tone === "danger" ? "warning" : model.win.tone}>
          <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {sections.live ? "Updates as the games play: points so far plus what each player has left, on the real game clock." : "Based on this week's projections."}
          </p>
        </SectionRow>
      ) : null}
      {sections.projected ? (
        <SectionRow id="projected" title="Projected finals" icon="trends" tone="success" summary={`${mineName} ${sections.projected.mine} · ${opponentName} ${sections.projected.opponent}`} value={projectedMargin}>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <span className="flex flex-col"><span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{mineName}</span><span className="font-extrabold tabular-nums">{sections.projected.mine}</span></span>
            <span className="flex flex-col items-end"><span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{opponentName}</span><span className="font-extrabold tabular-nums">{sections.projected.opponent}</span></span>
          </div>
          {sections.projectedLine ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{sections.projectedLine}</p> : null}
        </SectionRow>
      ) : null}
      {games.length > 0 ? (
        <SectionRow id="games" title="Games" icon="games" tone="muted" summary={[liveClock ? `${liveClock} · ${games.filter((g) => g.live).length} live` : `${games.length} played`, sections.playersLeft ? `${sections.playersLeft} players left` : null].filter(Boolean).join(" · ")} value={sections.playersLeft ? `${sections.playersLeft} left` : null} defaultOpen={games.some((g) => g.live)}>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {games.map((g) => (
              <li key={g.key} className="flex flex-col text-xs" data-testid="matchup-game">
                <span className="flex items-center justify-between gap-2 font-bold">
                  <span className="tabular-nums">{g.score}</span>
                  <span style={{ color: g.live ? "var(--color-success)" : "var(--color-text-muted)" }}>{g.live ? "● " : ""}{g.clock}</span>
                </span>
                {g.situation ? <span style={{ color: "var(--color-text-muted)" }}>{g.situation}</span> : null}
              </li>
            ))}
          </ul>
        </SectionRow>
      ) : null}
      {sections.live || plays.length > 0 ? (
        <SectionRow id="plays" title="Plays" icon="feed" tone="accent" summary={playsSummary} value={plays.length > 0 ? String(plays.length) : null} defaultOpen={realPlays.length > 0}>
          {plays.length === 0 ? (
            <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="matchup-plays-quiet">{quietLabel(sections.ageSeconds)}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" role="log" aria-live="polite">
              {plays.map((play) => {
                const mine = play.side === "mine";
                return (
                  <li key={play.id} className="flex min-w-0 items-center gap-2" data-testid="matchup-big-play-item">
                    <PlayerAvatar playerId={play.playerId ?? ""} size={32} name={play.name} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="break-words text-sm font-bold">{playerSurname(play.name) || play.name} · {play.detail}</span>
                      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                        {[play.clock, play.soFar ? "so far" : feedAgeLabel(play.at, now), play.approx && !play.soFar ? "approx." : null, `for ${mine ? mineName : opponentName}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-extrabold tabular-nums" style={{ color: mine && play.points >= 0 ? "var(--color-success)" : "var(--color-text-secondary)" }} data-testid="matchup-big-play-points">
                      {feedPointsLabel(play.points)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 text-[11px]" style={{ color: "var(--color-text-muted)" }}>Built from score changes between refreshes, so times are when we noticed.</p>
        </SectionRow>
      ) : null}
    </div>
  );
}

export function MatchupHeroCard({
  model,
  onOpenPlayer,
  action,
  liveSections,
  testId = "matchup-hero",
  bare = false,
  children,
}: {
  model: MatchupCardModel;
  /** Avatar tap: opens the player peek (web Quick View, sim player sheet). */
  onOpenPlayer?: (player: MatchupSwingPlayer) => void;
  /** The one primary action ("Open lineup"). */
  action?: ReactNode;
  /** Live sections (Matchup page only): Win odds, Projected finals, Games, Plays; absent elsewhere. */
  liveSections?: MatchupLiveSections;
  testId?: string;
  /** Render the body without its own card, for placing inside a CompactModule (no card inside a card). */
  bare?: boolean;
  children?: ReactNode;
}) {
  const winTone = model.win ? TONE[model.win.tone] : "var(--color-accent)";
  const wrap = (inner: ReactNode) =>
    bare ? (
      <div className="flex flex-col gap-3" data-testid={testId}>
        {inner}
      </div>
    ) : (
      <AccentCard accent="var(--color-accent-strong)" as="section" data-testid={testId}>
        {inner}
      </AccentCard>
    );
  return wrap(
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "var(--letter-spacing-badge)" }} data-testid="matchup-kicker">
          {model.kicker}
        </span>
        {model.win && !liveSections ? <ToneBadge label={model.win.label} color={winTone} testId="matchup-win-chip" /> : null}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2" role="group" aria-label={`${model.mine.name} ${model.mine.score}, ${model.opponent.name} ${model.opponent.score}`}>
        <span className="flex min-w-0 flex-col">
          <span className="text-3xl font-extrabold tabular-nums leading-none" data-testid="matchup-my-score">
            {model.mine.score}
          </span>
          <span className="break-words text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {model.mine.name}
          </span>
        </span>
        <span className="pb-1 text-xs font-extrabold" style={{ color: "var(--color-text-muted)" }} aria-hidden="true">
          vs
        </span>
        <span className="flex min-w-0 flex-col items-end text-right">
          <span className="text-3xl font-extrabold tabular-nums leading-none" style={{ color: "var(--color-text-secondary)" }} data-testid="matchup-opp-score">
            {model.opponent.score}
          </span>
          <span className="max-w-full break-words text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {model.opponent.name}
          </span>
        </span>
      </div>
      {model.bar != null ? (
        <div
          className="h-2 w-full overflow-hidden"
          style={{ borderRadius: "var(--radius-pill)", background: "color-mix(in srgb, var(--color-text-muted) 30%, var(--color-surface-muted))" }}
          role="img"
          aria-label={`Win chance ${model.bar}%`}
        >
          <div className="h-full" style={{ width: `${model.bar}%`, background: "var(--color-success)" }} />
        </div>
      ) : null}
      {liveSections ? null : (
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="matchup-detail">
        {[model.basis === "projected" ? "Projected points" : null, model.detail].filter(Boolean).join(" · ")}
      </p>
      )}
      <SwingPlayers swing={model.swing} onOpenPlayer={onOpenPlayer} />
      {liveSections ? <MatchupLiveSectionsView model={model} sections={liveSections} mineName={model.mine.name} opponentName={model.opponent.name} /> : null}
      {action}
      {children}
    </>,
  );
}

export function MatchupTicker({ model, week, href, testId = "matchup-ticker" }: { model: MatchupCardModel; week: number | null; href: string; testId?: string }) {
  const parts = matchupTickerParts(model, week);
  const winColor = model.win ? TONE[model.win.tone] : null;
  return (
    <AccentCard accent="var(--color-accent)" as="section" compact data-testid={testId}>
      <Link href={href} aria-label={`Matchup: ${compactSummaryText(parts)}. Open`} className="flex items-center gap-2" style={{ minHeight: "var(--touch-target-min)", color: "inherit", textDecoration: "none" }}>
        <span className="w-11 shrink-0 text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-text-muted)" }}>
          {parts[0].text}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-extrabold tabular-nums">{parts[1].text}</span>
        {model.win && winColor ? <ToneBadge label={`${model.win.pct}%`} color={winColor} /> : null}
        <span aria-hidden="true" data-row-arrow style={{ color: "var(--color-accent)" }}>
          →
        </span>
      </Link>
    </AccentCard>
  );
}
