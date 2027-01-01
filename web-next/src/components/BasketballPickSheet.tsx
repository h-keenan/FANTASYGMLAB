"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { InjuryChip } from "@/components/InjuryChip";
import { PlayerLine } from "@/components/ui/PlayerLine";
import { Sheet } from "@/components/ui/Sheet";
import type { BasketballPick } from "@/lib/basketball";
import { BB_COPY, bbSheetView } from "@/lib/basketballView";

import "./basketball.css";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * The pick sheet for one player: why we picked, the player's games as one-choice rows, "Keep our pick" and "Use my choice".
 * Mobile twin: mobile/src/components/BasketballPickSheet.tsx. Copy and rows come from lib/basketballView.ts.
 */
export function BasketballPickSheet({
  pick,
  busy,
  error,
  onClose,
  onKeep,
  onChoose,
}: {
  pick: BasketballPick;
  busy: boolean;
  error: string;
  onClose: () => void;
  onKeep: (playerId: string) => void;
  onChoose: (playerId: string, gameId: string) => void;
}) {
  const view = bbSheetView(pick);
  const [chosen, setChosen] = useState<string | null>(pick.game?.game_id ?? null);
  const radios = useRadioGroup(view.rows.findIndex((row) => row.gameId === chosen));
  const changed = chosen != null && chosen !== (pick.game?.game_id ?? null);
  return (
    <Sheet
      open
      onClose={onClose}
      title={view.name}
      description={view.meta}
      size="sm"
      className="bb-scope"
      testId="basketball-pick-sheet"
      footer={
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            {view.canKeep ? (
              <Button className="flex-1" fullWidth disabled={busy} onClick={() => onKeep(pick.player_id)}>
                {BB_COPY.keepOurPick}
              </Button>
            ) : null}
            <Button
              className="flex-1"
              fullWidth
              variant={view.canKeep ? "secondary" : "primary"}
              disabled={busy || !changed}
              onClick={() => chosen && onChoose(pick.player_id, chosen)}
            >
              {BB_COPY.useMyChoice}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-caption" style={{ color: "var(--color-text-secondary)" }}>
              {error}
            </p>
          ) : view.lockNote ? (
            <p className="text-caption text-center" style={{ color: "var(--color-text-muted)" }}>
              {view.lockNote}
            </p>
          ) : null}
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-3">
          <PlayerLine name={pick.name} position={pick.pos} team={pick.team_id} />
          {view.chip ? <InjuryChip chip={view.chip} /> : null}
        </div>
        {view.why ? (
          <div className="glass-nested rounded-2xl px-3 py-2" style={{ borderColor: "var(--color-accent)" }}>
            <p className="text-label font-bold" style={{ color: "var(--color-accent)" }}>
              {view.whyTitle}
            </p>
            <p className="text-body">{view.why}</p>
          </div>
        ) : null}
        <p className="text-body-sm font-bold" style={{ color: "var(--color-text-secondary)" }}>
          {BB_COPY.pickOneGame}
        </p>
        <div {...radios.group} aria-label={BB_COPY.pickOneGame} className="flex flex-col gap-2">
          {view.rows.map((row, rowIndex) => (
            <button
              key={row.gameId}
              type="button"
              {...radios.item(rowIndex)}
              disabled={!row.canPick && !row.isCurrent}
              className="bb-option"
              onClick={() => setChosen(row.gameId)}
              data-testid="basketball-option"
            >
              <span className="text-label font-bold" style={{ width: 40, color: "var(--color-text-secondary)" }}>
                {row.day}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-sm font-bold">{row.rest}</span>
                <span className="text-caption" style={{ color: "var(--color-text-secondary)" }}>
                  {row.note}
                </span>
              </span>
              {row.badge ? <span className="bb-badge text-caption font-bold">{row.badge}</span> : null}
              <span className="bb-radio" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
