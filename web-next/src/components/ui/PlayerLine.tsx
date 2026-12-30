"use client";

import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import type { AvatarTier } from "@/lib/playerAnatomy";
import { PlayerName } from "@/components/PlayerName";

/**
 * One player inside a pop-up: photo, "J. Surname" (never ellipsized, see PlayerName), a small position and team line and an
 * optional value on the right (money and positive value read green via `valueTone`). The one row the trade check-in, the recap
 * and Wrapped share. Twin: mobile/src/components/PlayerLine.tsx.
 */
export function PlayerLine({
  playerId,
  name,
  position,
  team,
  detail,
  value,
  valueTone = "neutral",
  tier = "row",
}: {
  playerId?: string | null;
  name: string;
  position?: string | null;
  team?: string | null;
  /** Extra words after position and team on the small line (e.g. "Top 2 of 12 quarterbacks"). */
  detail?: string | null;
  value?: string | null;
  valueTone?: "neutral" | "positive" | "caution";
  tier?: AvatarTier;
}) {
  const meta = [position, team, detail].filter(Boolean).join(" · ");
  const valueColor =
    valueTone === "positive" ? "var(--color-success)" : valueTone === "caution" ? "var(--color-warning)" : "var(--color-text-secondary)";
  return (
    // The whole line opens the player (photo, name and sub-line are one tap target and one tab stop); a line with no player id stays plain.
    <PlayerTap player={{ id: playerId, name, position, team }} className="block w-full min-w-0 text-left" nonInteractive={!playerId ? "an asset without a player id (a pick or a name only row) has no quick view to open" : undefined}>
    <div className="flex items-center gap-2" data-testid="player-line">
      <PlayerAvatarSlot
        player={{ id: playerId, name, position, team }}
        tier={tier}
        nonInteractive={!playerId ? "an asset without a player id (a pick or a name only row) has no quick view to open" : "inside the line's own tap target"}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
          <PlayerName name={name} short />
        </span>
        {meta ? (
          <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {meta}
          </span>
        ) : null}
      </div>
      {value ? (
        <span className="shrink-0 text-sm font-bold" style={{ color: valueColor }}>
          {value}
        </span>
      ) : null}
    </div>
    </PlayerTap>
  );
}
