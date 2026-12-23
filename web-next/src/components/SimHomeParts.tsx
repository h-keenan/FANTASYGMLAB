"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerName } from "@/components/PlayerName";
import { SimProgressBar } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { SimPlayerChip, SimSheet, SimTeamLink, simToneColor } from "@/components/SimGameParts";
import { Delta } from "@/components/ui/Delta";
import { bandSimNoRedTone, percentBand } from "@/lib/verdictTone";
import { simCrestSpec } from "@/lib/simCrest";
import { simHeadshotId, type SimGamePlayer, type SimTransactionPlayer } from "@/lib/simGame";
import {
  simFeedOpenLabel,
  simFeedTarget,
  type SimArcModel,
  type SimChip,
  type SimFeedItem,
  type SimHeroModel,
  type SimMilestoneModel,
  type SimThisWeekModel,
} from "@/lib/simHomeView";
import { SimAchievementBadge } from "@/components/SimAchievements";
import { SimRaceBlock } from "@/components/SimArcParts";
import type { SimArc } from "@/lib/simGame";
import { simAchievementColor } from "@/lib/simAchievements";
import { Icon } from "@/components/ui/Icon";

/** The glass card every identity-home block sits on (existing `glass-surface` token; no new surface). */
const CARD = "glass-surface flex flex-col gap-3 p-4";
const EYEBROW = "text-label font-extrabold uppercase";
const EYEBROW_STYLE = { letterSpacing: "var(--letter-spacing-badge)" } as const;

export function SimChipPill({ chip }: { chip: SimChip }) {
  return <ToneBadge label={chip.label} color={simToneColor(chip.tone)} size="sm" />;
}

/** A player face (photo or fallback ring) that opens the player sheet when tapped. */
export function SimFace({ player, size = 44, onOpen }: { player: Pick<SimGamePlayer, "id" | "headshot_id" | "name" | "pos" | "team">; size?: number; onOpen?: (player: SimGamePlayer) => void }) {
  const avatar = <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={size} />;
  if (!onOpen) return <span className="inline-flex shrink-0">{avatar}</span>;
  return (
    <button type="button" className="inline-flex shrink-0 items-center justify-center" style={{ minWidth: "var(--touch-target-min)", minHeight: "var(--touch-target-min)" }} onClick={() => onOpen(player as SimGamePlayer)}>
      {avatar}
      <span className="sr-only">{`${player.name}. Open player details`}</span>
    </button>
  );
}

/** A face with the player's name (never ellipsized) and a meta line under it; `side` puts a small caption (a role) between them. */
export function SimFaceTile({ player, size = 52, meta, caption, captionColor, onOpen, row = false }: { player: Pick<SimGamePlayer, "id" | "headshot_id" | "name" | "pos" | "team">; size?: number; meta?: string; caption?: string; captionColor?: string; onOpen?: (player: SimGamePlayer) => void; row?: boolean }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${row ? "w-full" : "flex-col text-center"}`}>
      <SimFace player={player} size={size} onOpen={onOpen} />
      <span className={`flex min-w-0 flex-col leading-tight ${row ? "flex-1" : "items-center"}`}>
        <PlayerName name={player.name} className="text-xs font-bold" />
        {caption ? <span className="text-caption uppercase" style={{ color: captionColor }}>{caption}</span> : null}
        {meta ? <span className="text-caption tabular-nums" style={{ color: "var(--color-text-muted)" }}>{meta}</span> : null}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Identity hero
// ---------------------------------------------------------------------------------------------------------------------

/** The team-identity hero: crest, name, season and week, record, streak (Delta), rank and the playoff chip. One card, not a stack. */
export function SimHomeHero({ model, onOpen }: { model: SimHeroModel; onOpen?: () => void }) {
  const tint = simCrestSpec(model.name).primary;
  const body = (
    <>
      <SimTeamLogo name={model.name} size="sheet" label />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "color-mix(in srgb, var(--color-accent) 70%, var(--color-text-primary))" }}>{model.eyebrow}</span>
        <h2 className="min-w-0 break-words text-headline font-extrabold leading-tight" style={{ textWrap: "balance" }}>{model.name}</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {model.streak ? <Delta pill value={model.streak.signed} label={model.streak.signed > 0 ? "W streak" : "L streak"} testId="sim-hero-streak" /> : null}
          {model.rankLabel ? <ToneBadge label={model.rankLabel} color="var(--color-accent)" size="sm" /> : null}
          {model.playoff ? <SimChipPill chip={model.playoff} /> : null}
        </div>
      </div>
      {model.record ? (
        <div className="flex shrink-0 flex-col items-end">
          <span className="text-display font-extrabold leading-none tabular-nums" data-testid="sim-hero-record">{model.record}</span>
          <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-text-muted)" }}>Record</span>
        </div>
      ) : null}
    </>
  );
  return (
    <section
      className={`${CARD} enter-rise`}
      style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${tint} 26%, var(--color-surface)) 0%, var(--color-surface) 62%)`, boxShadow: `0 0 28px -10px color-mix(in srgb, ${tint} 55%, transparent)` }}
      aria-label={`${model.name} identity`}
      data-testid="sim-identity-hero"
    >
      {onOpen ? (
        <button type="button" className="flex w-full items-center gap-3 text-left" onClick={onOpen}>{body}<span className="sr-only">. Open team page</span></button>
      ) : (
        <div className="flex items-center gap-3">{body}</div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// This week game card
// ---------------------------------------------------------------------------------------------------------------------

export function SimThisWeekCard({
  model,
  youName,
  onOpenPlayer,
  onSetLineup,
  onMatchup,
}: {
  model: SimThisWeekModel;
  youName: string;
  onOpenPlayer: (player: SimGamePlayer) => void;
  onSetLineup: () => void;
  onMatchup: () => void;
}) {
  if (model.bye || !model.opponentName) {
    return (
      <section className={CARD} data-testid="sim-this-week">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-warning)" }}>{`Week ${model.week} · Bye`}</span>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>You do not play this week. Use it to work the wire and your trades.</p>
      </section>
    );
  }
  const pct = model.winProb == null ? 50 : Math.round(model.winProb * 100);
  const band = bandSimNoRedTone(percentBand(pct));
  const tone = band;
  return (
    <section className={CARD} data-testid="sim-this-week" aria-label="This week">
      <div className="flex items-center justify-between gap-2">
        <span className={`${EYEBROW} flex items-center gap-1.5`} style={{ ...EYEBROW_STYLE, color: "var(--color-success)" }}>
          <span aria-hidden="true" className="inline-block h-2 w-2" style={{ borderRadius: "50%", background: "var(--color-success)" }} />
          {model.playoff ? `Playoffs · Week ${model.week}` : `This week · Week ${model.week}`}
        </span>
        {model.tag ? <ToneBadge label={model.tag} color="var(--color-premium)" size="sm" /> : null}
      </div>
      <div className="grid grid-cols-2 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SimTeamLogo name={youName} size="card" />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="text-sm font-bold">You</span>
            <span className="text-caption tabular-nums" style={{ color: "var(--color-text-muted)" }}>{`proj ${(model.youProj ?? 0).toFixed(1)}`}</span>
          </span>
        </div>
        <div className="flex min-w-0 flex-row-reverse items-center gap-2 text-right">
          <SimTeamLink teamId={model.opponentId} name={model.opponentName} size="card" hideName />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="whitespace-nowrap text-[clamp(0.7rem,3.6vw,0.875rem)] font-bold sm:text-sm">{model.opponentName}</span>
            <span className="text-caption tabular-nums" style={{ color: "var(--color-text-muted)" }}>{`proj ${(model.oppProj ?? 0).toFixed(1)}`}</span>
          </span>
        </div>
      </div>
      {model.winLabel ? <div className="flex justify-center"><ToneBadge label={model.winLabel} color={simToneColor(tone)} size="sm" testId="sim-this-week-win" /></div> : null}
      <SimProgressBar done={pct} total={100} tone={tone} label={`${pct}% win chance`} />
      {model.faces.length > 0 ? (
        <div className="flex items-center gap-1" data-testid="sim-this-week-faces">
          {model.faces.map((p) => <SimFace key={p.id} player={p} size={40} onOpen={onOpenPlayer} />)}
          <span className="min-w-0 flex-1 pl-1 text-xs" style={{ color: "var(--color-text-secondary)" }}>{`Your top ${model.faces.length} projected starters`}</span>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Button fullWidth onClick={onSetLineup}>Set lineup</Button>
        <Button fullWidth variant="secondary" onClick={onMatchup}>Matchup</Button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// League feed rows
// ---------------------------------------------------------------------------------------------------------------------

function faceOf(p: SimTransactionPlayer): Pick<SimGamePlayer, "id" | "headshot_id" | "name" | "pos" | "team"> {
  return { id: p.id, headshot_id: p.headshot_id, name: p.name, pos: p.pos, team: p.team ?? null };
}

/** The lead mark of a feed row: the first player's face, else the first team's crest. Never a button of its own: the whole row is one. */
function FeedMark({ item, names, size }: { item: SimFeedItem; names: Record<string, string>; size: number }) {
  const p = item.players[0];
  if (p) return <SimFace player={faceOf(p)} size={size} />;
  const id = item.score?.winnerId ?? item.teamIds[0];
  const name = (id ? names[id] : undefined) ?? item.lead;
  return <SimTeamLogo name={name || "Team"} size={size >= 44 ? "card" : "row"} />;
}

/**
 * One compact line of the league feed, tappable as a whole: mark, bold lead + text, kind chip and a trailing chevron. It is one real
 * button (keyboard focus, pressed state, 44px) that opens the story (simFeedTarget); the story sheet leads on to each player and team.
 */
export function SimFeedRow({ item, names, onOpen, first = false, showWeek = false }: { item: SimFeedItem; names: Record<string, string>; onOpen?: (item: SimFeedItem) => void; first?: boolean; showWeek?: boolean }) {
  const body = (
    <>
      <FeedMark item={item} names={names} size={40} />
      <span className="min-w-0 flex-1 text-sm leading-snug">
        {item.lead ? <span className="font-bold">{item.lead} </span> : null}
        <span style={{ color: "var(--color-text-secondary)" }}>{item.text}</span>
      </span>
      <ToneBadge label={showWeek && item.week != null ? `Wk ${item.week}` : item.label} color={simToneColor(showWeek ? "muted" : item.tone)} size="sm" />
      {onOpen ? <span className="shrink-0" style={{ color: "var(--color-text-muted)" }} aria-hidden="true"><Icon name="chevron-right" size="sm" /></span> : null}
    </>
  );
  return (
    <li style={first ? undefined : { borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="sim-feed-row" data-kind={item.kind}>
      {onOpen ? (
        <button type="button" className="flex w-full items-center gap-3 py-2 text-left" style={{ minHeight: 56, background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }} aria-label={simFeedOpenLabel(item)} onClick={() => onOpen(item)}>
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-2">{body}</div>
      )}
    </li>
  );
}

/** The story behind a feed row: kind and week, the text, the teams, the score of an upset and every player (each opens its own sheet). */
export function SimFeedSheet({ item, names, onOpenPlayer, onClose }: { item: SimFeedItem; names: Record<string, string>; onOpenPlayer?: (player: SimGamePlayer) => void; onClose: () => void }) {
  const s = item.score;
  const teamIds = s ? [s.winnerId, s.loserId] : item.teamIds;
  return (
    <SimSheet title={`${item.label}${item.week != null ? ` · Week ${item.week}` : ""}`} onClose={onClose}>
      <div className="flex flex-col gap-3 pt-1" data-testid="sim-feed-sheet">
        <div className="flex items-center gap-2 pr-10">
          <ToneBadge label={item.label} color={simToneColor(item.tone)} size="sm" />
          {item.week != null ? <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Week ${item.week}`}</span> : null}
        </div>
        <p className="text-title-sm font-extrabold leading-tight">{item.lead ? `${item.lead} ${item.text}`.trim() : item.text}</p>
        {teamIds.map((id) => (
          <div key={id} className="flex items-center justify-between gap-3">
            <SimTeamLink teamId={id} name={names[id] ?? "Team"} size="row" />
            {s ? <span className="tabular-nums text-xl font-extrabold" style={{ color: id === s.winnerId ? "var(--color-success)" : "var(--color-text-secondary)" }}>{(id === s.winnerId ? s.winnerPts : s.loserPts).toFixed(1)}</span> : null}
          </div>
        ))}
        {s ? <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{`#${s.winnerRank} in the standings beat #${s.loserRank}.`}</p> : null}
        {item.players.map((p) => (
          <div key={`${p.role}-${p.id}`} className="flex items-center gap-2">
            <ToneBadge label={p.role} color={simToneColor(p.role === "get" || p.role === "add" ? "success" : "muted")} size="xs" />
            <SimPlayerChip player={p} size={32} onOpen={onOpenPlayer} />
          </div>
        ))}
      </div>
    </SimSheet>
  );
}

/** Feed rows that each open their story: a player (an injury), a team (a streak) or the story sheet (trades, waivers, upsets). */
export function SimFeedList({ items, names, onOpenPlayer, onOpenTeam, showWeek = false, label }: { items: SimFeedItem[]; names: Record<string, string>; onOpenPlayer?: (player: SimGamePlayer) => void; onOpenTeam?: (teamId: string) => void; showWeek?: boolean; label?: string }) {
  const [story, setStory] = useState<SimFeedItem | null>(null);
  const open = (item: SimFeedItem) => {
    const t = simFeedTarget(item);
    if (t.kind === "player" && onOpenPlayer) onOpenPlayer(t.player as unknown as SimGamePlayer);
    else if (t.kind === "team" && onOpenTeam) onOpenTeam(t.teamId);
    else setStory(item);
  };
  return (
    <>
      <ul className="flex flex-col" aria-label={label}>
        {items.map((item, i) => <SimFeedRow key={item.id} item={item} names={names} onOpen={open} first={i === 0} showWeek={showWeek} />)}
      </ul>
      {story ? <SimFeedSheet item={story} names={names} onOpenPlayer={onOpenPlayer} onClose={() => setStory(null)} /> : null}
    </>
  );
}

/** The "Around the league" preview on Home: three stories, each opening its story, and a link to the full feed. */
export function SimFeedPreview({ items, names, onOpenPlayer, onOpenTeam, onFull }: { items: SimFeedItem[]; names: Record<string, string>; onOpenPlayer: (player: SimGamePlayer) => void; onOpenTeam?: (teamId: string) => void; onFull: () => void }) {
  if (items.length === 0) return null;
  return (
    <section className={CARD} aria-label="Around the league" data-testid="sim-home-feed">
      <div className="flex items-center justify-between gap-2">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Around the league</span>
        <button type="button" className="tap-link text-sm font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }} onClick={onFull} data-testid="sim-home-feed-full">Full feed <Icon name="chevron-right" size="sm" /></button>
      </div>
      <SimFeedList items={items} names={names} onOpenPlayer={onOpenPlayer} onOpenTeam={onOpenTeam} />
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Season arc and milestone
// ---------------------------------------------------------------------------------------------------------------------

/** Current standing, the margin over the playoff cut and (when the engine has two stored weeks) the rank-by-week race. Tap opens the full arc. */
export function SimArcCard({ model, arc, onOpen }: { model: SimArcModel; arc?: SimArc | null; onOpen: () => void }) {
  if (model.rank == null && !model.line) return null;
  return (
    <section className={CARD} aria-label="Season arc" data-testid="sim-season-arc">
      <div className="flex items-center justify-between gap-2">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color: "var(--color-accent)" }}>Season arc</span>
        {model.chip ? <SimChipPill chip={model.chip} /> : null}
      </div>
      <button type="button" className="flex w-full items-end justify-between gap-3 text-left" onClick={onOpen}>
        <span className="flex items-baseline gap-2">
          {model.rank != null ? <span className="text-display font-extrabold leading-none tabular-nums">{`#${model.rank}`}</span> : null}
          <Delta value={model.rankDelta} hideFlat label={model.rankDelta != null && model.rankDelta !== 0 ? (Math.abs(model.rankDelta) === 1 ? "spot" : "spots") : undefined} testId="sim-arc-delta" />
        </span>
        <span className="min-w-0 pb-1 text-right text-sm" style={{ color: "var(--color-text-secondary)" }}>{model.line}</span>
        <span className="sr-only">. Open the season arc</span>
      </button>
      {arc ? <SimRaceBlock arc={arc} /> : null}
    </section>
  );
}

/** A milestone from the existing achievements: gold is the premium colour, used here because a badge is the reward. */
export function SimMilestoneCard({ model }: { model: SimMilestoneModel }) {
  const color = simAchievementColor(model.achievement);
  return (
    <section className="glass-surface flex items-center gap-3 p-4" style={{ boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 40%, transparent)` }} aria-label="Milestone" data-testid="sim-milestone">
      <SimAchievementBadge a={model.achievement} size={44} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className={EYEBROW} style={{ ...EYEBROW_STYLE, color }}>{model.eyebrow}</span>
        <span className="break-words text-title-sm font-extrabold leading-tight">{model.name}</span>
        {model.next ? <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{model.next}</span> : null}
        {model.nextPct != null ? <SimProgressBar done={model.nextPct} total={100} tone="accent" label={`${Math.round(model.nextPct)}% of the way to the next badge`} /> : null}
      </div>
    </section>
  );
}
