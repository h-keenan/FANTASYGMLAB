"use client";

import { Icon } from "@/components/ui/Icon";
import { WeatherNoteLine } from "@/components/ui/CaveatChip";
import { weatherNote } from "@/lib/computedSurface";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { PlayerCard } from "@/components/PlayerCardKit";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerName } from "@/components/PlayerName";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { VersusRow, type VersusSide } from "@/components/ui/VersusRow";
import { VERSUS_AVATAR, marksOnScreen, versusLead, type VersusLead } from "@/lib/versusRow";
import {
  headlinePoints,
  playerGameStatusLine,
  playerStatusChips,
  trendVsProjection,
  type ChipTone,
  type PlayerCardModel,
} from "@/lib/playerCard";
import { PillRow } from "@/components/PillRow";
import { FactList } from "@/components/ui/Facts";
import { glueFacts } from "@/lib/textGlue";
import { PositionBadge } from "@/components/PositionBadge";
import { TickNumber } from "@/components/TickNumber";
import type { MatchupSide, MatchupWinProbability } from "@/lib/api";
import { changedPlayerIds, slotTotals, sortSlots, type SlotComparison, type SlotSortMode } from "@/lib/lineupSlots";
import { freshnessLabel } from "@/lib/liveScores";
import { formatSigned } from "@/lib/matchupPresentation";
import { marginNowLabel } from "@/lib/matchupModules";

/**
 * Two-sided, slot-by-slot lineup comparison: my player card and the
 * opponent's side by side on desktop, stacked on phones, with a center slot
 * label + mini win bar per row. Slot logic: lib/lineupSlots.ts (shared with
 * the app). Cards: components/PlayerCardKit.tsx (docs/player-card.md).
 */

/** Which players' live points just changed between two payloads (drives the card pulse). */
/** The applied forecast-weather reason (and the points it cost) on a starter's own projection; null when none applied. */
function sourceWeatherNote(source: unknown) {
  const projection = (source as { projection?: { point_estimate?: number | null; weather?: { applied?: boolean; reason?: string | null; points_before?: number | null } | null } | null }).projection;
  return weatherNote(projection?.weather, projection?.point_estimate);
}

export function usePointPulses(slots: SlotComparison[]): Map<string, number> {
  const previous = useRef<SlotComparison[] | null>(null);
  const [pulses, setPulses] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    const changed = changedPlayerIds(previous.current, slots);
    previous.current = slots;
    if (changed.size === 0) return;
    setPulses((current) => {
      const next = new Map(current);
      for (const id of changed) next.set(id, (next.get(id) ?? 0) + 1);
      return next;
    });
  }, [slots]);
  return pulses;
}

export function ComparisonHeader({
  slots,
  odds,
  ageSeconds,
  live,
  sort,
  onSort,
  trailing,
}: {
  slots: SlotComparison[];
  /** Kept for the page's call: the win chance itself is on the score card above (one owner per fact). */
  odds?: MatchupWinProbability | null | undefined;
  ageSeconds?: number | null;
  live: boolean;
  sort: SlotSortMode;
  onSort: (mode: SlotSortMode) => void;
  /** The lineup's help marks, at the end of the facts line. */
  trailing?: ReactNode;
  /** Kept for old callers; the header is the same line at every width. */
  mine?: MatchupSide;
  opponent?: MatchupSide;
  leagueId?: string | null;
  desk?: boolean;
}) {
  void odds;
  const totals = slotTotals(slots);
  const showFinal = slots.some((slot) => slot.remaining >= 1);
  const leads = slots.filter((slot) => slot.leader === "mine").length;
  const trails = slots.filter((slot) => slot.leader === "opponent").length;
  const hasDeciding = slots.some((slot) => slot.decides);
  // The score card above already shows both scores and the win chance, so what is left is ONE quiet line: the margin on these
  // lineups, the projected finals while games are still to play, the slot count and how fresh the data is.
  const facts = [
    marginNowLabel(totals.marginNow, formatSigned(totals.marginNow)),
    showFinal ? `Proj final ${totals.mineFinal.toFixed(1)} to ${totals.opponentFinal.toFixed(1)}` : null,
    `You lead ${leads} slot${leads === 1 ? "" : "s"}, trail ${trails}`,
  ].filter(Boolean) as string[];
  return (
    <div className="flex flex-col gap-2" data-testid="comparison-header">
      <div className="flex items-center justify-between gap-2 text-body-sm" style={{ color: "var(--color-text-muted)" }}>
        <span className="min-w-0 flex-1" data-testid="header-facts" title="Your margin on the lineups' current totals (the win chance projects the whole week)">
          <FactList
            items={[
              ...facts.map((text) => ({ key: text, node: glueFacts(text) })),
              ...(ageSeconds != null ? [{ key: "asof", node: <span data-testid="header-asof">{freshnessLabel(ageSeconds)}</span> }] : live ? [{ key: "live", node: "Live" }] : []),
            ]}
          />
        </span>
        {trailing}
      </div>
      {hasDeciding ? (
        <PillRow
          options={[
            { label: "Lineup order", value: "lineup" },
            { label: "Deciding first", value: "decisive" },
          ]}
          active={sort}
          onSelect={(value) => onSort(value as SlotSortMode)}
        />
      ) : null}
    </div>
  );
}

type GlyphKind = "live" | "upcoming" | "final" | "bye" | "out";

/** Status as color AND shape (never color alone): live = filled dot, upcoming = hollow ring, final = check, bye = dash, out = x. */
export function StatusGlyph({ kind, tone }: { kind: GlyphKind; tone: ChipTone }) {
  const color = DOT_COLOR[tone];
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ color, flexShrink: 0 }} data-glyph={kind}>
      {kind === "live" ? <circle cx="5" cy="5" r="3.2" fill="currentColor" className="motion-safe:animate-pulse" /> : null}
      {kind === "upcoming" ? <circle cx="5" cy="5" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" /> : null}
      {kind === "final" ? <path d="M1.8 5.2 4.2 7.6 8.4 2.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {kind === "bye" ? <path d="M2 5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
      {kind === "out" ? <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : null}
    </svg>
  );
}

const DOT_COLOR: Record<ChipTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
};

/** One side of a row as the shared VersusRow draws it: face, score, name, one small line. */
function versusSideOf(cell: SlotComparison["mine"], { mirror, lead, pulseKey, onEdit }: { mirror: boolean; lead: VersusLead; pulseKey: number; onEdit?: () => void }): VersusSide | null {
  if (cell.kind === "none") return null;
  if (cell.kind === "empty") {
    return {
      avatar: null,
      score: null,
      lead,
      name: null,
      empty: (
        <span className="text-caption italic px-1" style={{ color: onEdit ? "var(--color-accent)" : "var(--color-text-muted)" }}>
          {onEdit ? <button type="button" onClick={onEdit}>Empty, tap to fill</button> : "Empty slot"}
        </span>
      ),
    };
  }
  const card: PlayerCardModel = cell.card;
  const head = headlinePoints(card);
  const trend = trendVsProjection(card);
  const gameLine = playerGameStatusLine(card);
  const chips = playerStatusChips(card);
  const primary = chips[0];
  const flag = chips.find((chip) => chip.kind === "questionable" || chip.kind === "doubtful");
  // While editing, the whole row side is the swap button (an overlay), but the photo and the name sit above it and still open the
  // Player Quick View: a player's identity never does nothing, and never nests a button in a button.
  const identity = { ...cell.source, sourceLabel: "Matchup" };
  const zone = (node: ReactNode, cls: string) =>
    onEdit ? (
      <PlayerIdentityTrigger identity={identity} className={`relative z-10 pointer-events-auto ${cls}`}>
        {node}
      </PlayerIdentityTrigger>
    ) : (
      node
    );
  // Live or final: the real points are the big number and the projection moves to the small line.
  const proj = head.kind === "pts" ? (card.projectedFinal ?? card.projection) : null;
  const small =
    primary || flag || gameLine || proj != null ? (
      <span className={`inline-flex flex-wrap items-center gap-x-1${mirror ? " flex-row-reverse justify-end" : ""}`} data-testid="compact-game-line">
        {primary ? (
          <span className="inline-flex items-center" data-testid={`compact-status-${primary.kind}`} title={primary.label}>
            <StatusGlyph kind={primary.kind as GlyphKind} tone={primary.tone} />
            <span className="sr-only">{primary.label}</span>
          </span>
        ) : null}
        {flag ? <span className="font-bold" style={{ color: DOT_COLOR[flag.tone] }}>{flag.kind === "doubtful" ? "D" : "Q"}</span> : null}
        {gameLine ? <span className="whitespace-nowrap">{gameLine}</span> : null}
        {proj != null ? (
          <span className="tabular-nums whitespace-nowrap" /* verdict-color-ok: live-scoring projected-final move, not a usage state; below projection stays muted, never red */ style={trend && trend.dir === "up" ? { color: "var(--color-success)" } : undefined} title="Projected final" data-testid="compact-proj-final">
            {trend ? (trend.dir === "up" ? <Icon name="trend-up" size="sm" /> : trend.dir === "down" ? <Icon name="trend-down" size="sm" /> : null) : null}
            {`proj ${proj.toFixed(1)}`}
          </span>
        ) : null}
      </span>
    ) : null;
  const score =
    head.value != null ? (
      <TickNumber value={head.value} />
    ) : (
      <span style={{ color: "var(--color-text-muted)" }}>{card.bye || card.out ? "0.0" : "-"}</span>
    );
  const pulse = pulseKey > 0 ? <span key={pulseKey} className="player-card-pulse" aria-hidden="true" /> : null;
  const wrap = (content: ReactNode, cls: string) =>
    onEdit ? (
      <div className={`${cls} relative`}>
        {pulse}
        <button type="button" onClick={onEdit} aria-label={`Swap ${card.name}`} className="absolute inset-0 w-full rounded-lg" data-testid="compact-swap" />
        <div className={`relative pointer-events-none flex w-full min-w-0 items-center gap-2${mirror ? " flex-row-reverse text-right" : ""}`}>{content}</div>
      </div>
    ) : (
      <PlayerIdentityTrigger identity={identity} className={`${cls} relative`}>
        {pulse}
        {content}
      </PlayerIdentityTrigger>
    );
  return {
    avatar: zone(<PlayerAvatar playerId={card.playerId} tier={card.tier} size={VERSUS_AVATAR} name={card.name} position={card.position} team={card.team} />, "shrink-0"),
    score,
    lead,
    name: zone(<PlayerName name={card.name} className="text-label leading-tight" style={{ color: "var(--color-text-secondary)" }} />, `w-full${mirror ? " items-end" : ""}`),
    small,
    wrap,
  };
}

/** One player-by-player row of the lineup comparison: the shared VersusRow, opening to the two full player cards. */
export function CompactSlotRow({
  slot,
  pulses,
  onEditMine,
  open,
  onToggle,
  first = false,
}: {
  slot: SlotComparison;
  pulses: Map<string, number>;
  onEditMine?: () => void;
  open: boolean;
  onToggle: () => void;
  first?: boolean;
}) {
  const emphasis = (side: "mine" | "opponent") => slotEmphasis(slot, side);
  const pulse = (cell: SlotComparison["mine"]) => (cell.kind === "player" && cell.card.playerId ? (pulses.get(cell.card.playerId) ?? 0) : 0);
  return (
    <VersusRow
      slot={slot.label}
      first={first}
      close={slot.decides}
      open={open}
      onToggle={onToggle}
      centerLabel={`${slot.label} details`}
      position={<PositionBadge position={slot.slot} label={slot.label} />}
      mine={versusSideOf(slot.mine, { mirror: false, lead: versusLead(slot.leader, "mine"), pulseKey: pulse(slot.mine), onEdit: onEditMine })}
      theirs={versusSideOf(slot.opponent, { mirror: true, lead: versusLead(slot.leader, "opponent"), pulseKey: pulse(slot.opponent) })}
      expanded={([["mine", slot.mine], ["opponent", slot.opponent]] as const).map(([side, cell]) =>
        cell.kind === "player" ? (
          <div key={side} className="flex flex-col gap-1 min-w-0">
            <PlayerCard variant="matchup" model={cell.card} emphasis={emphasis(side)} sideTag={side === "mine" ? "you" : "opp"} identity={{ ...cell.source, sourceLabel: "Matchup" }} />
            <WeatherNoteLine note={sourceWeatherNote(cell.source)} />
          </div>
        ) : null,
      )}
    />
  );
}

function slotEmphasis(slot: SlotComparison, side: "mine" | "opponent"): "win" | "lose" | "even" {
  return versusLead(slot.leader, side);
}

/** The legend lists only the marks that are on screen: a status glyph per kind in use, "Close" when a row carries it, and how to open a row. */
function PhoneLegend({ slots }: { slots: SlotComparison[] }) {
  const kinds = slots.flatMap((slot) => [slot.mine, slot.opponent].map((cell) => (cell.kind === "player" ? playerStatusChips(cell.card)[0]?.kind : null)));
  const marks = marksOnScreen(kinds);
  const tones: Record<string, [ChipTone, string]> = { live: ["success", "Live"], upcoming: ["accent", "Upcoming"], final: ["muted", "Final"], bye: ["warning", "Bye"], out: ["danger", "Out"] };
  const close = slots.some((slot) => slot.decides);
  return (
    <p className="m-0 flex items-center gap-x-3 gap-y-1 flex-wrap text-caption font-semibold" style={{ color: "var(--color-text-muted)" }} data-testid="slot-legend">
      {marks.map((kind) => (
        <span key={kind} className="inline-flex items-center gap-1">
          <StatusGlyph kind={kind} tone={tones[kind][0]} />
          {tones[kind][1]}
        </span>
      ))}
      {close ? <span className="inline-flex items-center gap-1"><span style={{ color: "var(--color-warning)" }}>Close</span> decides it</span> : null}
      <span>Tap the middle to expand</span>
    </p>
  );
}

export function SlotList({
  slots,
  sort,
  planEditIndex,
}: {
  slots: SlotComparison[];
  sort: SlotSortMode;
  /** Planner mode: maps a slot to a handler that opens the swap sheet (undefined: not editable). */
  planEditIndex?: (slot: SlotComparison) => (() => void) | undefined;
}) {
  const pulses = usePointPulses(slots);
  const ordered = useMemo(() => sortSlots(slots, sort), [slots, sort]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <PhoneLegend slots={slots} />
      <ol className="flex flex-col list-none p-0 m-0" aria-label="Lineup comparison by slot">
        {ordered.map((slot, index) => (
          <CompactSlotRow
            key={slot.key}
            slot={slot}
            pulses={pulses}
            first={index === 0}
            onEditMine={planEditIndex?.(slot)}
            open={openKey === slot.key}
            onToggle={() => setOpenKey((current) => (current === slot.key ? null : slot.key))}
          />
        ))}
      </ol>
    </div>
  );
}
