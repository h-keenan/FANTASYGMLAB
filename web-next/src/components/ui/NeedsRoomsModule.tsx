"use client";

import { useState } from "react";

import { PositionBadge } from "@/components/PositionBadge";
import { CompactModule } from "@/components/ui/CompactModule";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipRow } from "@/components/ui/SurfaceChips";
import { needsHeadlineChip, needsRoom, type NeedsModelLike } from "@/lib/dataSurface";
import { Icon } from "@/components/ui/Icon";

const VISIBLE_CHIPS = 2;

function RoomRow({ room }: { room: NonNullable<ReturnType<typeof needsRoom>> }) {
  const [open, setOpen] = useState(false);
  const hasMore = room.chips.length > VISIBLE_CHIPS || room.slotLine !== null;
  const face = (
    <span className="flex w-full flex-wrap items-center gap-2" data-testid={`needs-room-${room.position}`}>
      <PositionBadge position={room.position} />
      <SurfaceChipRow chips={room.chips} max={VISIBLE_CHIPS} inline />
      {hasMore ? (
        <span aria-hidden="true" className="ml-auto text-caption" style={{ color: "var(--color-text-muted)" }}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
        </span>
      ) : null}
    </span>
  );
  return (
    <div className="flex flex-col gap-1">
      {hasMore ? (
        <button type="button" aria-expanded={open} aria-label={`${room.position} need details`} onClick={() => setOpen((v) => !v)} className="text-left" style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", minHeight: "var(--touch-target-min)" }}>
          {face}
        </button>
      ) : (
        face
      )}
      <Collapse open={open}>
        <div className="flex flex-col gap-1 pl-1">
          <SurfaceChipRow chips={room.chips} max={VISIBLE_CHIPS} only="hidden" />
          {room.slotLine ? (
            <span className="text-caption" style={{ color: "var(--color-text-muted)" }} data-testid="needs-slot-line">
              {room.slotLine}
            </span>
          ) : null}
        </div>
      </Collapse>
    </div>
  );
}

/**
 * GM Plan's compact "Roster needs": the model's headline ("No glaring needs" / "Weakest: TE") collapsed, and per position the
 * weakest slot's league rank, short depth, aging starters and the future gap (two chips on the row, the rest and every slot's
 * rank one tap away). Renders nothing without a model or when no room has a number to show. App twin: components/NeedsRoomsModule.tsx.
 */
export function NeedsRoomsModule({ model, id = "gmplan.overview.needs" }: { model: NeedsModelLike | null | undefined; id?: string }) {
  const headline = needsHeadlineChip(model);
  const rooms = (model?.positions ?? []).map((p) => needsRoom(model, p.position)).filter((r): r is NonNullable<ReturnType<typeof needsRoom>> => r !== null);
  if (!headline && rooms.length === 0) return null;
  return (
    <CompactModule
      id={id}
      title="Roster needs"
      icon="roster"
      persist={false}
      testId="needs-rooms"
      parts={[
        headline ? { key: "h", text: headline.label, strong: true, tone: headline.tone === "success" ? "success" : "warning" } : null,
        rooms.length > 0 ? { key: "n", text: `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} with numbers` } : null,
      ]}
    >
      <div className="flex flex-col gap-2">
        {rooms.map((room) => (
          <RoomRow key={room.position} room={room} />
        ))}
      </div>
    </CompactModule>
  );
}
