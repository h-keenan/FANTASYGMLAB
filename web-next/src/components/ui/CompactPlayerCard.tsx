"use client";

import type { ReactNode } from "react";

import { PlayerName } from "@/components/PlayerName";
import { PositionBadge } from "@/components/PositionBadge";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import { PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER, type PlayerRef } from "@/lib/playerAnatomy";
import { positionLeadParts, type MetaPart } from "@/lib/playerMetaFit";
import { posAccentStyle, positionBadgeLabel } from "@/lib/playerPresentation";

/**
 * The compact player card used INSIDE other modules (trade give/get sides, bar rows, lineup slots): avatar, name +
 * position badge, a muted detail, one trailing value. It is the same anatomy as `PlayerAccordionRow` without the
 * accordion. The whole card is the tap target and opens the quick view by default (role button, 44px, press feedback);
 * pass `onOpen` to open something else or `nonInteractive="reason"` for a card inside a control that already acts
 * (a picker row that selects). A `trailing` that is itself a control needs `nonInteractive` on the card and its own
 * tap target beside it. Mobile twin: components/CompactPlayerCard.tsx.
 */
export function CompactPlayerCard({ player, detail, trailing, testId = "compact-player-card", onOpen, nonInteractive, shortName = false, stacked = false, compact = false }: { player: PlayerRef; detail?: ReactNode; trailing?: ReactNode; testId?: string; onOpen?: () => void; nonInteractive?: string; /** Trade cards: always "J. Surname" (PlayerName `short`). */ shortName?: boolean; /** Two-column sides (the trade scale): name on line one, position badge left and the trailing chips right-aligned on line two, so both sides share one column layout. */ stacked?: boolean; /** Trade cards keep the small card (dense photo, position pill): only the trade modules set this. */ compact?: boolean }) {
  const detailText = typeof detail === "string" && detail ? detail : null;
  const detailNode = detailText ? null : detail;
  const metaParts: MetaPart[] = [...positionLeadParts(player.position, player.position ? positionBadgeLabel(player.position) : null), ...(detailText ? [{ key: "detail", text: detailText }] : [])];
  const card = stacked ? (
    <div className="pos-accent flex min-w-0 flex-col gap-0.5 py-0.5" style={posAccentStyle(player.position)} data-testid={testId}>
      <span className="flex min-w-0 items-center gap-2">
        <PlayerAvatarSlot player={player} tier="dense" nonInteractive="the whole card is the tap target" />
        <span className="flex min-w-0 flex-1 flex-col">
          <PlayerName name={player.name} short={shortName} className="min-w-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }} />
          {detail ? <span className="text-xs leading-4" style={{ color: "var(--color-text-muted)" }}>{detail}</span> : null}
        </span>
      </span>
      <span className="flex min-w-0 items-center justify-between gap-2">
        <PositionBadge position={player.position} />
        {trailing ? <span className="ml-auto shrink-0 text-sm font-extrabold tabular-nums">{trailing}</span> : null}
      </span>
    </div>
  ) : compact ? (
    // Principled narrow-width layout: the identity block (avatar + name + pill) keeps a 10rem floor, and the trailing
    // chips (grade ring + value) wrap onto a second line instead of squeezing the name to a sliver.
    <div className="pos-accent flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5" style={{ minHeight: 40, ...posAccentStyle(player.position) }} data-testid={testId}>
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-2">
      <PlayerAvatarSlot player={player} tier="dense" nonInteractive="the whole card is the tap target" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 min-[1024px]:flex-wrap min-[1024px]:gap-y-0.5">
          <PlayerName name={player.name} short={shortName} className="min-w-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }} />
          <PositionBadge position={player.position} />
        </span>
        {detail ? <span className="text-xs leading-4" style={{ color: "var(--color-text-muted)" }}>{detail}</span> : null}
      </span>
      </span>
      {trailing ? <span className="ml-auto shrink-0 text-sm font-extrabold tabular-nums">{trailing}</span> : null}
    </div>
  ) : (
    // Module 3 row: the one player-row anatomy (photo 44, name 16 semibold, position in its colour first on the 13 meta line, ONE trailing number).
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5" style={{ minHeight: PLAYER_ROW_MIN_HEIGHT }} data-testid={testId}>
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-3">
        <PlayerAvatarSlot player={player} tier={PLAYER_ROW_TIER} nonInteractive="the whole card is the tap target" />
        <span className="flex min-w-0 flex-1 flex-col">
          <PlayerName name={player.name} short={shortName} className="min-w-0 text-body-lg font-semibold" style={{ color: "var(--color-text-primary)" }} />
          <PlayerMetaLine parts={metaParts} />
          {detailNode ? <span className="text-label leading-4" style={{ color: "var(--color-text-secondary)" }}>{detailNode}</span> : null}
        </span>
      </span>
      {trailing ? <span className="ml-auto shrink-0 font-bold tabular-nums" style={{ fontSize: "var(--text-title-sm)" }}>{trailing}</span> : null}
    </div>
  );
  return (
    <PlayerTap player={player} onOpen={onOpen} nonInteractive={nonInteractive}>
      {card}
    </PlayerTap>
  );
}
