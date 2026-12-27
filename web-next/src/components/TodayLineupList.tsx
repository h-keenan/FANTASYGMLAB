"use client";

import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { ListRow, Surface } from "@/components/ui/kit";
import { SectionHeading } from "@/components/SectionHeading";
import type { DayLineupRow } from "@/lib/todayDay";

/**
 * Your lineup as one plain list with separators (twin of mobile/src/components/TodayLineupList.tsx): photo, "J. Surname" in
 * full, slot and game line under it, points (his game has started) or the projection on the right. Renders nothing without
 * a lineup. Read-only: a row opens the player, nothing here changes a lineup.
 */
export function TodayLineupList({ rows }: { rows: ReadonlyArray<DayLineupRow> }) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-[var(--heading-gap)]" data-testid="today-lineup">
      <SectionHeading sentenceCase>Your lineup</SectionHeading>
      <Surface padding="none">
        {rows.map((r) => (
          <ListRow
            key={r.key}
            avatar={<PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier="row" nonInteractive="the row names the player" />}
            title={r.name}
            subtitle={[r.slot, r.injury, r.sub].filter(Boolean).join(" · ")}
            value={r.value ?? undefined}
            valueLabel={r.valueKind === "points" ? "points" : r.valueKind === "projected" ? "projected" : undefined}
            testId="today-lineup-row"
          />
        ))}
      </Surface>
    </section>
  );
}
