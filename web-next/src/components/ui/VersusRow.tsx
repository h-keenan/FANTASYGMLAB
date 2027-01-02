"use client";

import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import { Collapse } from "@/components/ui/Presence";
import { VERSUS_ROW_MIN_HEIGHT, type VersusLead } from "@/lib/versusRow";

/**
 * THE player-by-player row (twin of mobile/src/components/VersusRow.tsx; facts in lib/versusRow.ts): your player on the left,
 * theirs mirrored on the right, the position centred between them. Each side is the 40px avatar, the score (projected before the
 * game, real points once it is live or final, 17px bold; the higher side in primary text, the lower one muted) with the name
 * (13px, never cut) under it and one optional small line (status mark, "proj 15.7"). The centre opens the row (chevron);
 * "Close" (amber) sits under the position only on the rows that decide the matchup. Rows live in ONE list with thin lines
 * between them, inside the module's own card. Matchup "Lineup comparison" and the Fantasy Sim matchup sheet both use it.
 */
export interface VersusSide {
  avatar: ReactNode;
  /** The score as drawn (a number, or a muted word for a missing projection); null draws nothing. */
  score: ReactNode;
  lead: VersusLead;
  name: ReactNode;
  /** 12px muted line under the name: the game status mark, "proj 15.7". */
  small?: ReactNode;
  /** Wraps the face and text in the tap target that opens the player (the page's own). */
  wrap?: (content: ReactNode, cls: string) => ReactNode;
  /** A slot with nobody in it: drawn instead of the face and score. */
  empty?: ReactNode;
}

function Side({ side, end }: { side: VersusSide | null; end: boolean }) {
  if (!side) return <div />;
  const dir = end ? " flex-row-reverse text-right" : " text-left";
  const cls = `flex h-full w-full min-w-0 items-center gap-1.5 py-2${dir}`;
  if (side.empty) return <div className={cls}>{side.empty}</div>;
  // One body element holds the face and the text, so under 360px CSS can lay them on a small grid (face + score on one line, the name and
  // the small line under them across the whole side) without the page's own tap wrapper getting in the way.
  const content = (
    <span className={`versus-body flex w-full min-w-0 items-center gap-1.5${end ? " flex-row-reverse" : ""}`} data-end={end ? "" : undefined}>
      <span className="versus-avatar shrink-0">{side.avatar}</span>
      <span className={`versus-text flex min-w-0 flex-1 flex-col gap-0.5${end ? " items-end" : ""}`}>
        <span className="versus-score text-title-sm font-bold leading-tight tabular-nums" style={{ color: side.lead === "lose" ? "var(--color-text-muted)" : "var(--color-text-primary)" }} data-testid="versus-score">
          {side.score}
        </span>
        <span className="versus-name block max-w-full text-label leading-tight [overflow-wrap:break-word]" style={{ color: "var(--color-text-secondary)" }}>{side.name}</span>
        {side.small ? <span className="versus-small text-caption leading-tight" style={{ color: "var(--color-text-muted)" }}>{side.small}</span> : null}
      </span>
    </span>
  );
  return side.wrap ? <>{side.wrap(content, cls)}</> : <div className={cls}>{content}</div>;
}

export function VersusRow({
  mine,
  theirs,
  position,
  close = false,
  open,
  onToggle,
  expanded,
  slot,
  first = false,
  centerLabel,
}: {
  mine: VersusSide | null;
  theirs: VersusSide | null;
  /** The position, drawn as the shared coloured glyph (PositionBadge). */
  position: ReactNode;
  /** This row is one of the closest still in play. */
  close?: boolean;
  open?: boolean;
  onToggle?: () => void;
  /** What opens under the row; without it the centre is not a button and draws no chevron. */
  expanded?: ReactNode;
  slot: string;
  first?: boolean;
  centerLabel: string;
}) {
  return (
    <li className="slot-row flex flex-col" style={first ? undefined : { borderTop: "var(--border-width-default) solid var(--color-border)" }} data-decides={close ? "true" : undefined} data-testid="slot-row" data-slot={slot} data-compact="true">
      <div className="versus-grid grid items-stretch gap-1" style={{ minHeight: VERSUS_ROW_MIN_HEIGHT }}>
        <Side side={mine} end={false} />
        {expanded != null ? (
          <button type="button" onClick={onToggle} aria-expanded={open === true} aria-label={centerLabel} className="flex flex-col items-center justify-center gap-0.5" style={{ color: "inherit", minHeight: "var(--touch-target-min)" }} data-testid="slot-center">
            {position}
            {close ? <span className="text-label font-semibold leading-none" style={{ color: "var(--color-warning)" }} data-testid="slot-close">Close</span> : null}
            <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-up" : "chevron-down"} size="sm" /></span>
          </button>
        ) : (
          <div className="flex flex-col items-center justify-center gap-0.5" data-testid="slot-center">
            {position}
            {close ? <span className="text-label font-semibold leading-none" style={{ color: "var(--color-warning)" }} data-testid="slot-close">Close</span> : null}
          </div>
        )}
        <Side side={theirs} end />
      </div>
      {expanded != null ? (
        <Collapse open={open === true}>
          <div className="flex flex-col gap-1.5 pb-2" data-testid="slot-expanded">{expanded}</div>
        </Collapse>
      ) : null}
    </li>
  );
}
