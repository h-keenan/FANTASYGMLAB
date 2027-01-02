"use client";

import { useState, type ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { PositionBadge } from "@/components/PositionBadge";
import { ToneBadge } from "@/components/ToneBadge";
import { InsightLink } from "@/components/ui/InsightLink";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { CompactModule } from "@/components/ui/CompactModule";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipRow } from "@/components/ui/SurfaceChips";
import { needsHeadlineChip, needsRoom, type NeedsModelLike } from "@/lib/dataSurface";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import type { FacePlayer, RankBar, StrengthTile, TileTone } from "@/lib/myTeamCompact";
import { ROOM_STRENGTH_COPY, type RoomBar } from "@/lib/myTeamRooms";
import { positionColorVar, positionTextClass } from "@/lib/playerPresentation";

const TONE_VAR: Record<TileTone | "danger", string> = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  information: "var(--color-information)",
  danger: "var(--color-warning)",
};

function ref(p: FacePlayer) {
  return { id: p.player_id, name: p.name ?? "Player", position: p.position, team: p.team ?? null, tier: p.tier ?? null };
}

/** Overlapping real player photos (shared avatar slot, dense tier) with a "+N" overflow chip. */
export function FaceStack({ players, extra = 0, tier = "dense" }: { players: ReadonlyArray<FacePlayer>; extra?: number; tier?: "dense" | "row" }) {
  return (
    <span className="flex items-center" data-testid="face-stack">
      {players.map((p, i) => (
        <span key={p.player_id} style={{ marginLeft: i === 0 ? 0 : -8, zIndex: players.length - i }} className="rounded-full">
          <PlayerAvatarSlot player={ref(p)} tier={tier} nonInteractive="face stack sits inside a row that opens the group" />
        </span>
      ))}
      {extra > 0 ? (
        <span className="ml-1 text-xs font-bold tabular-nums" style={{ color: "var(--color-text-muted)" }}>
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

type League = { id: string; name: string };

function RankBarRow({ bar: b, league }: { bar: RankBar; league?: League }) {
  const row = (
    <>
      <span className="w-28 shrink-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
        {b.label}
      </span>
      <span className="h-1.5 flex-1 overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={`${b.label} ${b.value}`}>
        <span className="block h-full" style={{ width: `${Math.round((b.fill ?? 0) * 100)}%`, background: "var(--color-accent)", borderRadius: "var(--radius-pill)" }} />
      </span>
      <span className="w-10 shrink-0 text-right text-sm font-extrabold tabular-nums">{b.value}</span>
    </>
  );
  return league && b.insight ? (
    <InsightLink insight={b.insight} league={league} spoken={[b.label, b.value]} className="flex items-center gap-3" testId={`rank-bar-${b.key}`} noChevron>
      {row}
    </InsightLink>
  ) : (
    <div className="flex items-center gap-3" data-testid={`rank-bar-${b.key}`}>
      {row}
    </div>
  );
}

/** Rank bars: This season, Starters, Bench (and anything else ranked), one thin bar each. */
export function RankBarsModule({ bars, footer, league }: { bars: RankBar[]; footer?: ReactNode; league?: League }) {
  return (
    <CompactModule
      id="team.rank-bars"
      title="Rank bars"
      icon="stats"
      testId="rank-bars"
      parts={bars.map((b) => ({ key: b.key, text: `${b.label} ${b.value}` }))}
    >
      <div className="flex flex-col gap-2">
        {bars.map((b) => (
          <RankBarRow key={b.key} bar={b} league={league} />
        ))}
        {footer}
      </div>
    </CompactModule>
  );
}

/**
 * Room strength: one bar per room, the depth of the room (lib/myTeamRooms.ts), in the room's position colour, with an optional
 * league-median tick and at most two amber callouts. Glass surface; the fills grow in from the left (room-bar-fill, opacity/transform
 * only, off under Reduce Motion). App twin: components/MyTeamCompact.tsx RoomStrength.
 */
export function RoomStrength({ bars }: { bars: RoomBar[] }) {
  if (bars.length === 0) return null;
  const anyMedian = bars.some((b) => b.median !== null);
  return (
    <section className="glass-surface enter-hero flex flex-col gap-3 p-4" data-testid="room-strength" aria-label={ROOM_STRENGTH_COPY.title}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-title font-bold" style={{ color: "var(--color-text-primary)" }}>{ROOM_STRENGTH_COPY.title}</h2>
        <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{ROOM_STRENGTH_COPY.caption}</span>
      </div>
      <div className="flex flex-col gap-2">
        {bars.map((bar, i) => {
          // positionColorVar returns the bare custom-property NAME ("--color-position-qb"); it must be wrapped in var() before it goes
          // into a gradient, or the whole background declaration is invalid and the fill paints nothing.
          const colorVar = positionColorVar(bar.position);
          const color = colorVar ? `var(${colorVar})` : "var(--color-accent)";
          const cls = positionTextClass(bar.position);
          return (
            <div key={bar.position} className="flex flex-col gap-1" data-testid={`room-bar-${bar.position}`}>
              <div className="flex items-center gap-3">
                <span className={`w-8 shrink-0 text-body-sm font-bold ${cls ?? ""}`}>{bar.position}</span>
                <span className="relative h-2 flex-1" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={`${bar.position} room strength ${bar.value}`}>
                  <span className="room-bar-fill block h-full" style={{ width: `${Math.round(bar.fill * 100)}%`, borderRadius: "var(--radius-pill)", background: color, animationDelay: `${i * 60}ms` }} />
                  {bar.median !== null ? <span className="absolute top-[-3px] h-[14px] w-[2px]" data-testid={`room-median-${bar.position}`} style={{ left: `${Math.round(Math.min(1, Math.max(0, bar.median / 100)) * 100)}%`, background: "var(--color-text-secondary)" }} /> : null}
                </span>
                <span className="w-9 shrink-0 text-right text-title font-bold tabular-nums" style={{ color: "var(--color-text-primary)" }}>{bar.value}</span>
              </div>
              {bar.callout ? <p className="pl-11 text-body-sm font-semibold" style={{ color: "var(--color-warning)" }}>{bar.callout}</p> : null}
            </div>
          );
        })}
      </div>
      {anyMedian ? <p className="text-label" style={{ color: "var(--color-text-secondary)" }}>{ROOM_STRENGTH_COPY.median}</p> : null}
    </section>
  );
}

/** ONE row of four tiles replaces Position Rooms and Team Analysis; a tap opens that room's detail under the row. */
export function PositionStrength({
  tiles,
  need,
  primary,
  notes,
  needsModel,
}: {
  tiles: StrengthTile[];
  need: string | null;
  primary: { label: string; href: string } | null;
  notes?: ReactNode;
  /** The numbers behind each room (slot ranks, depth, aging, future gap): opens under the tile, and can headline "No glaring needs". */
  needsModel?: NeedsModelLike | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const { openPlayer } = usePlayerQuickView();
  const active = tiles.find((t) => t.position === open) ?? null;
  const activeRoom = active ? needsRoom(needsModel, active.position) : null;
  // The biggest need lives in the hero only; this card keeps just the good news ("No glaring needs").
  const headline = need ? null : (() => { const h = needsHeadlineChip(needsModel); return h && h.tone === "success" ? h : null; })();
  return (
    <section className="glass-surface flex flex-col gap-2 p-3" data-testid="position-strength" aria-label="Position strength">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>
          Position strength
          {notes}
        </h2>
        {need ? (
          <span className="text-xs font-semibold" style={{ color: "var(--color-text-secondary)" }} data-testid="biggest-need">
            Biggest need: <strong style={{ color: "var(--color-warning)" }}>{need}</strong>
          </span>
        ) : headline ? (
          <span className="text-xs font-semibold" style={{ color: headline.tone === "success" ? "var(--color-success)" : "var(--color-warning)" }} data-testid="needs-headline">
            {headline.label}
          </span>
        ) : null}
      </div>
      <div className={`grid gap-1.5 max-[359px]:grid-cols-2 ${tiles.length <= 3 ? "grid-cols-3" : "grid-cols-4"}`}>
        {tiles.map((tile) => {
          const color = TONE_VAR[tile.tone];
          const isOpen = open === tile.position;
          return (
            <button
              key={tile.position}
              type="button"
              onClick={() => setOpen(isOpen ? null : tile.position)}
              aria-expanded={isOpen}
              aria-label={`${tile.position} ${tile.status}. ${isOpen ? "Hide" : "Show"} room details`}
              data-testid={`strength-tile-${tile.position}`}
              className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-1 py-2"
              style={{ background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)", border: isOpen ? `1px solid ${color}` : "1px solid transparent", cursor: "pointer", color: "inherit" }}
            >
              <PositionBadge position={tile.position} />
              <span className="flex w-full gap-0.5 px-1" role="img" aria-label={`${tile.position} room strength ${tile.level} of 4`}>
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} className="h-1 flex-1" style={{ borderRadius: "var(--radius-pill)", background: i <= tile.level ? color : "var(--color-surface-muted)" }} />
                ))}
              </span>
              <FaceStack players={tile.faces} extra={tile.extra} />
              <ToneBadge label={tile.status} color={color} size="xs" />
            </button>
          );
        })}
      </div>
      <Collapse open={active !== null}>
        {active ? (
          <div className="flex flex-col gap-2 px-1 pb-1" data-testid="room-detail">
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {active.body}
            </p>
            {activeRoom ? (
              <div className="flex flex-col gap-1" data-testid="room-needs">
                <SurfaceChipRow chips={activeRoom.chips} max={4} />
                {activeRoom.slotLine ? (
                  <span className="text-caption" style={{ color: "var(--color-text-muted)" }} data-testid="room-slot-ranks">
                    {activeRoom.slotLine}
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {active.faces.map((p) => (
                <button key={p.player_id} type="button" className="flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 text-xs font-semibold" style={{ background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)", border: "none", color: "inherit", cursor: "pointer" }} onClick={() => openPlayer({ ...p, name: p.name, sourceLabel: "My Team" } as Parameters<typeof openPlayer>[0])}>
                  <PlayerAvatarSlot player={ref(p)} tier="dense" nonInteractive="the chip opens the player" />
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </Collapse>
      {primary ? (
        <ButtonLink variant="primary" size="sm" href={primary.href}>
          {primary.label}
        </ButtonLink>
      ) : null}
    </section>
  );
}

/** One stacked bar (a distinct token color per group, 3px gaps) and a legend: where the team's value sits (starters, bench, IR, taxi). */
export function ValueSplit({ split }: { split: { segments: { key: string; label: string; percent: number }[]; color: (key: string) => string; line: string } }) {
  return (
    <div className="flex flex-col gap-2 px-1" data-testid="value-split">
      <span className="text-body-lg font-bold" style={{ color: "var(--color-text-primary)" }}>
        Where your value sits
      </span>
      <div className="flex w-full overflow-hidden" style={{ height: 10, gap: 3, borderRadius: 999 }} role="img" aria-label={split.line}>
        {split.segments.filter((s) => s.percent > 0).map((s) => (
          <span key={s.key} style={{ width: `${s.percent}%`, background: split.color(s.key), minWidth: 3 }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--color-text-secondary)", listStyle: "none", margin: 0, padding: 0 }} aria-hidden="true">
        {split.segments.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span style={{ width: 10, height: 10, borderRadius: 3, background: split.color(s.key), flex: "0 0 auto" }} />
            <span>{s.label}</span>
            <strong className="tabular-nums" style={{ color: "var(--color-text-primary)" }}>{s.percent}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
