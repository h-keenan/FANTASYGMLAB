"use client";

import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ListRow } from "@/components/ui/kit";
import { SectionHeading } from "@/components/SectionHeading";
import { PositionBadge } from "@/components/PositionBadge";
import { posAccentStyle } from "@/lib/playerPresentation";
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
      <SectionHeading sentenceCase>Your lineup</SectionHeading>
      <div className="today-lineup-card glass-surface">
        {rows.map((r) => (
          <div key={r.key} className="pos-accent" style={posAccentStyle(r.position)}>
          <ListRow
            avatar={r.playerId ? <PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier="row" nonInteractive="the row names the player" /> : <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{r.slot}</span>}
            title={r.name}
            titleExtra={r.position ? <PositionBadge position={r.position} /> : undefined}
            subtitle={[r.playerId ? r.slot : null, r.injury, r.sub].filter(Boolean).join(" \u00B7 ")}
            value={r.value ?? undefined}
            valueLabel={r.valueKind === "points" ? "points" : r.valueKind === "projected" ? "projected" : undefined}
            // The whole row is the one visible, focusable target (chevron + keyboard); a slot with no player has nothing to open.
            onPress={r.playerId ? () => openPlayer({ player_id: r.playerId as string, name: r.name, position: r.position, team: r.team, tier: null }) : undefined}
            ariaLabel={r.playerId ? `Open ${r.name}` : undefined}
            testId="today-lineup-row"
          />
          </div>
        ))}
      </div>
    </section>
  );
}
