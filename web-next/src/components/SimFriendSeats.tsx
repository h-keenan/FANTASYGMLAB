"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { EmptyState } from "@/components/EmptyState";
import { createSingleFlight } from "@/lib/latestRequest";
import {
  SEATS_NONE_BODY,
  SEATS_NONE_TITLE,
  SEATS_NOTE,
  SEATS_PICK_FIRST,
  SEATS_REMOVED_BODY,
  SEATS_REMOVED_TITLE,
  SEATS_TAKE_LABEL,
  SEATS_TITLE,
  seatStart,
  type LobbyOpenSeat,
  type VisitorSeatStage,
} from "@/lib/simFriendRules";

const muted = { color: "var(--color-text-secondary)" } as const;

/**
 * A started friend league, read by somebody with its code who is not in it: the teams the commissioner opened (pick one and take it as it
 * stands), or a plain line when none is open or they were removed. Mobile twin: mobile/src/components/SimFriendSeats.tsx.
 */
export function FriendOpenSeats({ stage, seats, busy, onTake }: { stage: VisitorSeatStage; seats: LobbyOpenSeat[]; busy: boolean; onTake: (teamId: string) => Promise<unknown> | void }) {
  const [flight] = useState(() => createSingleFlight());
  const [choice, setChoice] = useState<string | null>(null);
  if (stage === "removed") return <EmptyState title={SEATS_REMOVED_TITLE} subtitle={SEATS_REMOVED_BODY} centered />;
  if (stage === "closed") return <EmptyState title={SEATS_NONE_TITLE} subtitle={SEATS_NONE_BODY} centered />;
  const picked = seats.some((s) => s.team_id === choice) ? choice : seatStart(seats);
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="friend-open-seats">
        <h2 className="text-base font-bold">{SEATS_TITLE}</h2>
        <p className="text-sm" style={muted}>{SEATS_NOTE}</p>
        <Surface padding="none">
          {seats.map((s) => (
            <ListRow
              key={s.team_id}
              avatar={<SimTeamLogo name={s.team_name} seat={s.team_id} size="row" />}
              title={s.team_name}
              trailing={picked === s.team_id ? <Tag label="Picked" tone="accent" /> : undefined}
              chevron={false}
              onPress={() => setChoice(s.team_id)}
              ariaLabel={`${s.team_name}${picked === s.team_id ? ", picked" : ""}`}
            />
          ))}
        </Surface>
        <Button fullWidth loading={busy} disabled={!picked} disabledReason={SEATS_PICK_FIRST} onClick={() => picked && void flight.run(async () => { await onTake(picked); })}>{SEATS_TAKE_LABEL}</Button>
      </div>
    </Surface>
  );
}
