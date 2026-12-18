"use client";

import { useState } from "react";

import type { DraftPickAsset } from "@/lib/api";
import { PickValuationBreakdown } from "@/components/ui/PickValuationBreakdown";
import { Collapse } from "@/components/ui/Presence";
import { hasPickBreakdown, type PickValuationLike } from "@/lib/dataSurface";
import { PickAvatar } from "@/components/PickAvatar";
import { ValueStat } from "@/components/ValueStat";
import { Icon } from "@/components/ui/Icon";

/** Draft-pick avatar ("R1" over "#3") in the round player-photo slot. Kept under its old name for existing callers; see PickAvatar. */
export function PickPlate({ round, pickNo, size = 36 }: { round?: number | string | null; pickNo?: number | string | null; size?: number }) {
  return <PickAvatar round={round} pickNo={pickNo} size={size} />;
}

/**
 * The one draft-pick row: PickPlate + label + context line, and an optional
 * value with caption. Used by Draft Center, Players, and trade asset lists.
 * `dense` drops the padding for rows inside another list.
 */
export function PickRow({
  round,
  pickNo,
  label,
  context,
  value,
  caption,
  showDivider = false,
  dense = false,
  valuation,
}: {
  round?: number | string | null;
  pickNo?: number | string | null;
  label?: string | null;
  context?: string | null;
  /** Omit (undefined) to show no value column. */
  value?: number | null;
  caption?: string | null;
  showDivider?: boolean;
  dense?: boolean;
  /** The pick's valuation fields: with any of them the row taps open the early / mid / late bar and the value formula. */
  valuation?: PickValuationLike | null;
}) {
  const [open, setOpen] = useState(false);
  const expandable = hasPickBreakdown(valuation);
  const rowStyle = showDivider && !expandable ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined;
  const face = (
    <div className={`flex items-center gap-3 ${dense ? "py-1.5" : "px-3 py-2"}`} style={rowStyle}>
      <PickPlate round={round} pickNo={pickNo} />
      <div className="flex flex-col gap-0.5 min-w-0 mr-auto">
        <span className="text-sm font-bold break-words" style={{ color: "var(--color-text-primary)" }}>
          {label || (round ? `Round ${round}` : "Draft pick")}
        </span>
        {context ? (
          <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
            {context}
          </span>
        ) : null}
      </div>
      {value !== undefined ? (
        <div className="flex flex-col items-end gap-0.5 shrink-0">
          <ValueStat value={value != null ? Math.round(value) : "—"} />
          {caption ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {caption}
            </span>
          ) : null}
        </div>
      ) : null}
      {expandable ? (
        <span aria-hidden="true" className="shrink-0 text-caption" style={{ color: "var(--color-text-muted)" }}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
        </span>
      ) : null}
    </div>
  );
  if (!expandable || !valuation) return face;
  return (
    <div style={showDivider ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined} data-testid="pick-row-expandable">
      <button type="button" aria-expanded={open} aria-label={`${label || "Draft pick"}: ${open ? "hide" : "show"} valuation`} onClick={() => setOpen((v) => !v)} className="block w-full text-left" style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", minHeight: "var(--touch-target-min)" }}>
        {face}
      </button>
      <Collapse open={open}>
        <PickValuationBreakdown pick={valuation} />
      </Collapse>
    </div>
  );
}

/** Maps a DraftPickAsset (Draft Center / Players) onto PickRow's props. */
export function draftPickRowProps(pick: DraftPickAsset, showOwner: boolean) {
  const confidence =
    typeof pick.projection_confidence === "number" ? Math.round(pick.projection_confidence * 100) : null;
  const context = [pick.pick_tier, pick.projected_pick_range, showOwner ? pick.owner_team_name : null]
    .filter((bit): bit is string => Boolean(bit))
    .join(" · ");
  return {
    round: pick.round,
    label: pick.label,
    context: context || null,
    value: pick.score,
    caption: confidence !== null ? `${confidence}% conf` : null,
    valuation: pick,
  };
}
