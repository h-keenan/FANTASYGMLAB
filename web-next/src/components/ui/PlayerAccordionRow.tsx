"use client";

import { useCallback, useState, type ReactNode } from "react";

import { Money } from "@/components/Money";
import { PlayerName } from "@/components/PlayerName";
import { PositionBadge } from "@/components/PositionBadge";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { ToneBadge } from "@/components/ToneBadge";
import { PlayerBadges } from "@/components/ui/PlayerBadge";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import { canOpenPlayer } from "@/lib/playerTap";
import { posAccentStyle } from "@/lib/playerPresentation";
import { positionRankLabel, type LineupRole } from "@/lib/computedSurface";
import { nextOpenId, playerRowModel, type FactTone, type PlayerFactsInput, type PlayerFact } from "@/lib/playerAnatomy";
import type { BadgeInput } from "@/lib/playerBadges";
import type { SimGradeInput } from "@/lib/simGrade";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import { metaPartsFromStrings, type MetaPart } from "@/lib/playerMetaFit";
import { SkeletonPlayerRow } from "@/components/Skeleton";
import { Collapse } from "@/components/ui/Presence";
import { Icon } from "@/components/ui/Icon";

const TONE: Record<FactTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
};

const ROLE_COLOR: Record<LineupRole["tone"], string> = { success: "var(--color-success)", accent: "var(--color-accent)", muted: "var(--color-text-muted)" };

/** His role in the user's lineup model (Starter / Flex / Depth), a small chip beside the name. Tones: success / accent / neutral. */
function RoleChip({ role }: { role: LineupRole }) {
  return <span data-testid="row-role-chip" data-role={role.key}><ToneBadge label={role.label} color={ROLE_COLOR[role.tone]} /></span>;
}

/** The trailing caption: the label ("VALUE", "PROJ"), or, under a value with a real position rank, that rank as a plain NEUTRAL label ("WR45"). Never graded: a steady WR45 can be a fine starter. */
function TrailingCaption({ fact, position, rank }: { fact: PlayerFact; position?: string | null; rank?: number | null }) {
  const label = fact.key === "value" ? positionRankLabel(position, rank) : null;
  if (!label) {
    return <span className="text-caption font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>{fact.label}</span>;
  }
  return (
    <span
      className="text-caption font-extrabold tabular-nums px-1.5"
      data-testid="row-rank-chip"
      style={{ borderRadius: "var(--radius-pill)", background: "color-mix(in srgb, var(--color-text-primary) 8%, transparent)", color: "var(--color-text-secondary)", lineHeight: "1.125rem" }}
      aria-label={`${label} at his position, value`}
    >
      {label}
    </span>
  );
}

/** One open row at a time across a list: `const acc = usePlayerAccordion(); <PlayerAccordionRow open={acc.isOpen(id)} onToggle={() => acc.toggle(id)} />`. */
export function usePlayerAccordion() {
  const [openId, setOpenId] = useState<string | null>(null);
  const toggle = useCallback((id: string) => setOpenId((cur) => nextOpenId(cur, id)), []);
  return { openId, toggle, isOpen: (id: string) => openId === id };
}

function Fact({ fact }: { fact: PlayerFact }) {
  return (
    <div className="flex min-w-0 flex-col" data-fact={fact.key}>
      <span className="text-caption font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>{fact.label}</span>
      <span className="text-sm font-extrabold tabular-nums" style={{ color: fact.tone ? TONE[fact.tone] : "var(--color-text-primary)" }}><Money>{fact.value}</Money></span>
    </div>
  );
}

export type PlayerAccordionRowProps = PlayerFactsInput & {
  open: boolean;
  onToggle: () => void;
  badges?: BadgeInput[];
  /** His lineup role chip (Starter / Flex / Depth) from the lineup model, shown beside the name. Omit when there is no lineup data. */
  role?: LineupRole | null;
  /** Replaces the position pill text (a lineup slot such as "FLEX"). */
  positionLabel?: string | null;
  /** The ONE primary action of the expanded tile (the only gold control), e.g. "Trade ideas" / "Draft". */
  primaryAction?: ReactNode;
  /** Opens the full player sheet (PQV). */
  onOpenProfile?: () => void;
  /** Extra expanded content (reasons, notes). */
  children?: ReactNode;
  testId?: string;
  /** Screen-reader name for the row button (defaults to the player name). */
  ariaLabel?: string;
  /** Sim: the letter grade, drawn as a small tile at the end of the stats line (never a "GRADE" word, never in the trailing slot). */
  gradeTile?: SimGradeInput | null;
  /** Replaces the TEAM · Age · Bye line (the caller's parts, with the bye-soon tone and PROJ); fitted by the ladder in lib/playerMetaFit.ts, never ellipsized. */
  metaParts?: { key: string; text: string; tone?: FactTone }[];
  /** Drop the position pill when a slot label column already says it. */
  hidePosition?: boolean;
  /**
   * THE one trailing control of the row (the sim's Move button): a sibling of the row button, never nested in it. The row
   * itself stays one tap target that expands in place, so a row has one always-visible control and no more.
   */
  trailingAction?: ReactNode;
  /** Opens something other than the default quick view when the avatar or name is tapped. */
  onOpenPlayer?: () => void;
  /**
   * Opt out of the avatar + name tap (the whole row then only expands), with the reason. Never needed for a normal
   * list: the rule is that the avatar and name open the quick view and the rest of the row expands in place.
   */
  nonInteractive?: string;
  /**
   * Selection mode (Trade Finder, UI pass 5 D9): a leading check, `aria-pressed` instead of `aria-expanded`, and the whole row
   * toggles the selection (`onToggle`). Needs `nonInteractive` (the row is one toggle, avatar and name do not open a sheet) and
   * is never combined with an expanded body.
   */
  selected?: boolean;
  /** The ONE short reason line under the meta line (News headline, waiver or trade reason). Shown in full: it wraps, it is never clamped. Names never take this slot. */
  headline?: string | null;
  /** ONE extra status line under the meta line, for a row that needs it (the lineup's "Sub: A. Keller Jr." / "Backup: E. Stone"). Rows without one keep their height. */
  note?: ReactNode;
};

/**
 * THE player row (docs/ui-patterns.md, "Player anatomy"). Compact: a two-line inline accordion row (avatar, name +
 * position badge, TEAM · age · bye, one trailing key number or letter grade; no chevron because the whole row is the
 * tap target). Tapped it swells in place into a glass tile with projections / value / trend and the actions. Serves
 * FantasyDesk (`mode="desk"`) and Fantasy Sim (`mode="sim"`: grade, ADP, projection; never OVR or trade value).
 * Tap rule: the avatar and the name line open the player quick view, everything else in the row (stats line, trailing
 * figure, padding) expands the row. The expand control is a full-row button under the content; the avatar and name
 * sit above it. Mobile twin: components/PlayerAccordionRow.tsx; logic: lib/playerAnatomy.ts.
 */
export function PlayerAccordionRow({ open, onToggle, badges = [], role, positionLabel, primaryAction, onOpenProfile, children, testId = "player-accordion-row", ariaLabel, gradeTile, metaParts, hidePosition = false, trailingAction, headline, note, onOpenPlayer, nonInteractive, selected, ...input }: PlayerAccordionRowProps) {
  const { player } = input;
  const model = playerRowModel(input);
  const split = !nonInteractive && canOpenPlayer(player);
  const metaLine: MetaPart[] = metaParts ?? metaPartsFromStrings(model.meta);
  return (
    <div
      className="pos-accent min-w-0"
      data-testid={testId}
      data-open={open ? "true" : "false"}
      style={{
        ...posAccentStyle(player.position),
        ...(open
          ? {
              background: "var(--glass-bg, var(--color-surface))",
              border: "1px solid var(--color-accent)",
              borderRadius: "var(--radius-panel)",
              boxShadow: "var(--glass-shadow, none)",
              padding: "0.25rem 0.5rem 0.625rem",
              margin: "0.25rem 0",
            }
          : { borderBottom: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)", padding: "0.125rem 0.5rem", background: selected ? "var(--surface-selected)" : undefined }),
      }}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {split ? (
        <div className="relative flex min-w-0 flex-1" style={{ minHeight: "var(--touch-target-min)" }}>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={ariaLabel ?? `${player.name}, ${open ? "hide" : "show"} details`}
            data-row-toggle="true"
            className="absolute inset-0 w-full text-left"
            style={{ background: "none", border: 0, padding: 0 }}
          />
          <div className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2.5">
            <PlayerAvatarSlot player={player} tier="row" onOpen={onOpenPlayer} className="pointer-events-auto" />
          <span className="flex min-w-0 flex-1 flex-col">
            <PlayerTap player={player} onOpen={onOpenPlayer} className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left" minHeight={28}>
              <PlayerName name={player.name} className="min-w-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }} />
              {hidePosition ? null : <PositionBadge position={player.position} label={positionLabel ?? undefined} />}
              <PlayerBadges badges={badges} />
              {role ? <RoleChip role={role} /> : null}
            </PlayerTap>
            {metaLine.length > 0 || gradeTile ? (
              <PlayerMetaLine parts={metaLine} trailing={gradeTile ? <LetterGrade grade={gradeTile} size="xs" testId="row-grade" /> : null} />
            ) : null}
            {headline ? (
              <span className="text-label leading-snug" style={{ color: "var(--color-text-secondary)" }} data-testid="row-headline">{headline}</span>
            ) : null}
            {note}
          </span>
          {model.trailing && input.mode !== "sim" ? (
            <span className="flex shrink-0 flex-col items-end" data-testid="row-trailing">
              <span className="text-base font-extrabold tabular-nums leading-5" style={{ color: model.trailing.tone ? TONE[model.trailing.tone] : "var(--color-text-primary)" }}><Money>{model.trailing.value}</Money></span>
              <TrailingCaption fact={model.trailing} position={player.position} rank={input.positionRank} />
            </span>
          ) : null}
          </div>
        </div>
        ) : (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={selected === undefined ? open : undefined}
            aria-pressed={selected}
            aria-label={ariaLabel}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            style={{ minHeight: "var(--touch-target-min)" }}
          >
            {selected === undefined ? null : (
              <span
                aria-hidden="true"
                data-testid="row-check"
                className="inline-flex shrink-0 items-center justify-center text-xs font-extrabold"
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  border: `2px solid ${selected ? "var(--color-accent-strong)" : "var(--color-border-strong)"}`,
                  background: selected ? "var(--color-accent-strong)" : "transparent",
                  color: "var(--color-on-accent)",
                }}
              >
                {selected ? <Icon name="check" size="sm" /> : null}
              </span>
            )}
            <PlayerAvatarSlot player={player} tier="row" nonInteractive="the whole row button expands the row, no player tap" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <PlayerName name={player.name} className="min-w-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }} />
                {hidePosition ? null : <PositionBadge position={player.position} label={positionLabel ?? undefined} />}
                <PlayerBadges badges={badges} />
              {role ? <RoleChip role={role} /> : null}
              </span>
              {metaLine.length > 0 || gradeTile ? (
                <PlayerMetaLine parts={metaLine} trailing={gradeTile ? <LetterGrade grade={gradeTile} size="xs" testId="row-grade" /> : null} />
              ) : null}
              {headline ? (
              <span className="text-label leading-snug" style={{ color: "var(--color-text-secondary)" }} data-testid="row-headline">{headline}</span>
              ) : null}
              {note}
            </span>
            {model.trailing && input.mode !== "sim" ? (
              <span className="flex shrink-0 flex-col items-end" data-testid="row-trailing">
                <span className="text-base font-extrabold tabular-nums leading-5" style={{ color: model.trailing.tone ? TONE[model.trailing.tone] : "var(--color-text-primary)" }}>{model.trailing.value}</span>
                <TrailingCaption fact={model.trailing} position={player.position} rank={input.positionRank} />
              </span>
            ) : null}
          </button>
        )}
        {trailingAction ? <span className="flex shrink-0 items-center" data-testid="row-action">{trailingAction}</span> : null}
      </div>
      <Collapse open={open}>
        <div className="flex flex-col gap-2.5 pt-1" data-testid="row-expanded">
          {model.facts.length > 0 ? (
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(4, model.facts.length)}, minmax(0, 1fr))` }}>
              {model.facts.map((fact) => <Fact key={fact.key} fact={fact} />)}
            </div>
          ) : null}
          {children}
          {primaryAction || onOpenProfile ? (
            <div className="flex flex-wrap items-center gap-2">
              {primaryAction}
              {onOpenProfile ? (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="inline-flex items-center justify-center px-3 text-sm font-bold"
                  style={{ minHeight: "var(--touch-target-min)", border: "1px solid var(--color-border-strong)", borderRadius: "var(--radius-control)", color: "var(--color-text-primary)", background: "transparent" }}
                >
                  Open profile
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </Collapse>
    </div>
  );
}

/** The loading silhouette of a `PlayerAccordionRow` (same avatar tier, two text lines, trailing number, hairline). Use for a list whose players have not arrived. */
export function PlayerAccordionRowSkeleton({ trailing = true }: { trailing?: boolean }) {
  return (
    <div style={{ borderBottom: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)" }} data-testid="player-accordion-row-skeleton">
      <SkeletonPlayerRow trailing={trailing} />
    </div>
  );
}
