"use client";

import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ListRow } from "@/components/ui/kit";
import { SectionHeading } from "@/components/SectionHeading";
import { injuryTone } from "@/lib/myTeamPresentation";
import { PLAYER_ROW_TIER } from "@/lib/playerAnatomy";
import { positionBadgeLabel } from "@/lib/playerPresentation";
import { positionLeadParts, type MetaPart } from "@/lib/playerMetaFit";
import type { DayLineupRow } from "@/lib/todayDay";

/**
 * Your lineup as one plain list with separators (twin of mobile/src/components/TodayLineupList.tsx): photo, "J. Surname" in
 * full, slot and game line under it, points (his game has started) or the projection on the right. Renders nothing without
 * a lineup. Read-only: a row opens the player, nothing here changes a lineup.
 */
export function TodayLineupList({ rows }: { rows: ReadonlyArray<DayLineupRow> }) {
  const { openPlayer } = usePlayerQuickView();
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-[var(--heading-gap)]" data-testid="today-lineup">
      <SectionHeading icon="roster" topic="today">Your lineup</SectionHeading>
      <div className="today-lineup-card glass-surface">
        {rows.map((r) => (
          <ListRow
            key={r.key}
            avatar={r.playerId ? <PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier={PLAYER_ROW_TIER} nonInteractive="the row names the player" /> : <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{r.slot}</span>}
            title={r.name}
            metaParts={lineupMeta(r)}
            statusNote={r.injury ? { text: r.injury, tone: injuryNoteTone(r.injury) } : null}
            value={r.value ?? undefined}
            valueLabel={r.valueKind === "points" ? "points" : r.valueKind === "projected" ? "projected" : undefined}
            // The whole row is the one visible, focusable target (chevron + keyboard); a slot with no player has nothing to open.
            onPress={r.playerId ? () => openPlayer({ player_id: r.playerId as string, name: r.name, position: r.position, team: r.team, tier: null }) : undefined}
            ariaLabel={r.playerId ? `Open ${r.name}` : undefined}
            testId="today-lineup-row"
          />
        ))}
      </div>
    </section>
  );
}

/** Position first in its colour, a lineup slot ("FLEX") before it when the slot is not the position, then the game line. */
function lineupMeta(r: DayLineupRow): MetaPart[] {
  const parts = positionLeadParts(r.position, r.position ? positionBadgeLabel(r.position) : null, r.slot);
  if (parts.length === 0 && r.slot) parts.push({ key: "slot", text: r.slot });
  if (r.sub) parts.push({ key: "game", text: r.sub });
  return parts;
}

function injuryNoteTone(injury: string): "danger" | "warning" | "muted" {
  const tone = injuryTone(injury);
  return tone === "danger" ? "danger" : tone === "warning" ? "warning" : "muted";
}
