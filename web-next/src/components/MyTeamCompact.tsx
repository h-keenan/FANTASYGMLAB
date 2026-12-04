"use client";

import { useState, type ReactNode } from "react";

import { HighlightTarget } from "@/components/HighlightTarget";
import { ButtonLink } from "@/components/Button";
import { PositionBadge } from "@/components/PositionBadge";
import { ToneBadge } from "@/components/ToneBadge";
import { InsightLink } from "@/components/ui/InsightLink";
import type { InsightKey } from "@/lib/insightLinks";
import { StatusRingMark } from "@/components/ui/StatusHeader";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ExpandRow, ExpandRowGroup } from "@/components/ui/ExpandRow";
import { CompactModule } from "@/components/ui/CompactModule";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipRow } from "@/components/ui/SurfaceChips";
import { needsHeadlineChip, needsRoom, type NeedsModelLike } from "@/lib/dataSurface";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { formatScore } from "@/lib/myTeamPresentation";
import type { LineupFace, FacePlayer, GroupSummary, RankBar, StrengthTile, TileTone } from "@/lib/myTeamCompact";
import type { StatusRing } from "@/lib/statusHeader";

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

export interface HeroChip {
  key: string;
  label: string;
  value: string;
  /** Where the tile goes (lib/insightLinks.ts) when a league is known. */
  insight?: InsightKey;
}

type League = { id: string; name: string };

/** Rank ring + identity chip + the one team-value number, then three small stat chips. */
export function TeamHeroCompact({ ring, archetype, value, context, chips, league }: { league?: League; ring: StatusRing | null; archetype?: string | null; value: string; context: string | null; chips: HeroChip[] }) {
  return (
    <section className="glass-surface flex flex-col gap-2 p-3" data-testid="team-hero" aria-label="Team summary">
      <div className="flex items-center gap-3">
        {ring ? <StatusRingMark ring={ring} size={48} /> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {archetype ? (
            <span className="self-start">
              <ToneBadge label={archetype} color="var(--color-accent)" />
            </span>
          ) : null}
          <p className="text-lg font-extrabold leading-tight tabular-nums" style={{ color: "var(--color-text-primary)" }}>
            {value} <span className="text-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>team value</span>
          </p>
          {context ? (
            <p className="truncate text-xs" style={{ color: "var(--color-text-muted)" }}>
              {context}
            </p>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {chips.map((chip) => {
          const body = (
            <span className="flex flex-col items-center">
              <span className="text-base font-extrabold tabular-nums leading-tight">{chip.value}</span>
              <span className="text-caption font-semibold" style={{ color: "var(--color-text-muted)" }}>
                {chip.label}
              </span>
            </span>
          );
          const style = { background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)" };
          const cls = "flex items-center justify-center rounded-xl px-2 py-1";
          return league && chip.insight ? (
            <InsightLink key={chip.key} insight={chip.insight} league={league} spoken={[chip.label, chip.value]} className={cls} style={style} testId={`hero-chip-${chip.key}`} noChevron>
              {body}
            </InsightLink>
          ) : (
            <div key={chip.key} className={cls} style={style} data-testid={`hero-chip-${chip.key}`}>
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}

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

/** ONE row of four tiles replaces Position Rooms and Team Analysis; a tap opens that room's detail under the row. */
export function PositionStrength({
  tiles,
  need,
  primary,
  tradeHref,
  notes,
  needsModel,
}: {
  tiles: StrengthTile[];
  need: string | null;
  primary: { label: string; href: string } | null;
  tradeHref: string | null;
  notes?: ReactNode;
  /** The numbers behind each room (slot ranks, depth, aging, future gap): opens under the tile, and can headline "No glaring needs". */
  needsModel?: NeedsModelLike | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const { openPlayer } = usePlayerQuickView();
  const active = tiles.find((t) => t.position === open) ?? null;
  const activeRoom = active ? needsRoom(needsModel, active.position) : null;
  const headline = need ? null : needsHeadlineChip(needsModel);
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
      <div className="grid grid-cols-4 gap-1.5">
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
      {primary || tradeHref ? (
        <div className="flex gap-2">
          {primary ? (
            <ButtonLink variant="primary" size="sm" href={primary.href} className="flex-1">
              {primary.label}
            </ButtonLink>
          ) : null}
          {tradeHref ? (
            <ButtonLink variant={primary ? "secondary" : "primary"} size="sm" href={tradeHref} className="flex-1">
              Trade ideas
            </ButtonLink>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The starters as a face grid: slot badge on the photo, surname, projection; an amber ring + caption for locked/hurt. */
export function LineupFaces({
  faces,
  title,
  health,
  notes,
  highlightPlayerId,
  onOpen,
}: {
  faces: LineupFace[];
  title: string;
  health: { label: string; tone: "success" | "warning" };
  notes?: ReactNode;
  highlightPlayerId?: string;
  onOpen: (p: FacePlayer) => void;
}) {
  return (
    <section className="glass-surface flex flex-col gap-2 p-3" data-testid="lineup-faces" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>
          {title}
        </h2>
        <ToneBadge label={health.label} color={health.tone === "success" ? "var(--color-success)" : "var(--color-warning)"} testId="lineup-health" />
      </div>
      {notes}
      <ul className="lineup-faces-grid m-0 grid list-none grid-cols-5 gap-x-1 gap-y-2 p-0">
        {faces.map((face) => {
          const flagged = face.flag != null;
          return (
            <li key={face.player.player_id} data-testid="lineup-face" data-flag={face.flag ?? undefined} className="min-w-0">
              <HighlightTarget active={face.player.player_id === highlightPlayerId}>
                <button type="button" onClick={() => onOpen(face.player)} aria-label={`${face.player.name ?? "Player"}, ${face.slot}${face.flag ? `, ${face.flag}` : ""}. Open player`} className="lineup-face-btn flex w-full flex-col items-center gap-0.5" style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }}>
                  <span className="relative inline-flex rounded-full" style={flagged ? { boxShadow: "0 0 0 2px var(--color-warning)" } : undefined}>
                    <PlayerAvatarSlot player={ref(face.player)} tier="card" nonInteractive="the whole tile opens the player" />
                    <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-1 text-caption font-extrabold leading-4" style={{ background: "var(--color-surface-elevated, var(--color-surface-muted))", color: "var(--color-text-primary)", border: "1px solid var(--color-border)" }}>
                      {face.slot}
                    </span>
                  </span>
                  <span className="lineup-face-name">
                    <span className="mt-1 w-full truncate text-center text-xs font-semibold lineup-face-surname">{face.surname}</span>
                    <span className="lineup-face-sub text-xs" style={{ color: "var(--color-text-muted)" }}>{[face.player.position, face.player.team].filter(Boolean).join(" \u00B7 ")}</span>
                  </span>
                  <span className="text-xs font-bold tabular-nums" style={{ color: flagged ? "var(--color-warning)" : "var(--color-accent)" }}>
                    {face.flag ?? face.figure}
                  </span>
                </button>
              </HighlightTarget>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Bench / IR / Taxi / IDP (+ Keepers) as one grouped list: face stack + value chip, opening into the full rows. */
export function RosterGroups({
  groups,
  renderRows,
  highlightGroup,
  extraRows,
  split,
}: {
  groups: GroupSummary[];
  renderRows: (key: string) => ReactNode;
  highlightGroup?: string;
  extraRows?: ReactNode;
  split?: { segments: { key: string; label: string; percent: number }[]; color: (key: string) => string; line: string } | null;
}) {
  return (
    <div className="roster-rail flex flex-col gap-1.5">
      <ExpandRowGroup accent="var(--color-accent)" testId="roster-groups">
        {groups.map((g) => (
          <ExpandRow
            key={g.key}
            id={undefined}
            testId={`roster-group-${g.key}`}
            label={`${g.label}, ${g.count} players`}
            defaultOpen={highlightGroup === g.key}
            leading={g.faces.length > 0 ? <FaceStack players={g.faces} extra={g.extra} /> : undefined}
            icon={g.faces.length === 0 ? "roster" : undefined}
            title={`${g.label} · ${g.count}`}
            value={g.value > 0 ? formatScore(g.value) : undefined}
          >
            {renderRows(g.key)}
          </ExpandRow>
        ))}
        {extraRows}
      </ExpandRowGroup>
      {split ? (
        <div className="flex flex-col gap-1 px-1" data-testid="value-split">
          <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
            Where your value sits
          </span>
          <div className="flex h-2 w-full overflow-hidden" style={{ borderRadius: 999 }} role="img" aria-label={split.line}>
            {split.segments.map((s) => (
              <span key={s.key} style={{ width: `${s.percent}%`, background: split.color(s.key) }} />
            ))}
          </div>
          <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {split.line}
          </span>
        </div>
      ) : null}
    </div>
  );
}
