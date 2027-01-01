"use client";

import { Button } from "@/components/Button";
import { ListRow } from "@/components/ui/kit";
import { SimFace } from "@/components/SimHomeParts";
import { SimRosterLine, SimSheet, SimToneBadge } from "@/components/SimGameParts";
import type { SimGamePlayer } from "@/lib/simGame";
import {
  BACKUP_AUTOMATIC,
  BACKUP_CHANGE,
  BACKUP_LABEL,
  BACKUP_SHEET_EMPTY,
  backupSummary,
  recapRowAutosub,
  slotAutosubSpoken,
  type SimRecapSubFields,
  type SimRowAutosub,
  type SimSlotAutosub,
} from "@/lib/simAutosub";

/**
 * Autosub pieces shared by the lineup and the recap (docs/ui-patterns.md, "Autosub"). Everything they show comes from the server's words
 * (lib/simAutosub.ts); a missing field means the caller draws none of them. Mobile twin: mobile/src/components/SimAutosubParts.tsx.
 */

/** The one extra line under a lineup row: "Sub: A. Keller Jr." (green), "Backup: E. Stone", or "No sub available". A small avatar names the player. */
export function SimSubLine({ line, starterName }: { line: SimRowAutosub; starterName: string }) {
  return (
    <span
      className="mt-0.5 flex min-w-0 items-center gap-1.5 text-label font-bold leading-snug"
      role="note"
      aria-label={slotAutosubSpoken(starterName, line)}
      data-testid="autosub-line"
      data-kind={line.kind}
      style={{ color: line.kind === "sub" ? "var(--color-success)" : "var(--color-text-secondary)" }}
    >
      {line.player ? <span className="inline-flex shrink-0 max-[359px]:hidden"><SimFace player={{ id: line.player.id, name: line.player.name, pos: line.player.pos as SimGamePlayer["pos"], team: line.player.team ?? null, headshot_id: line.player.headshot_id }} size={24} /></span> : null}
      <span className="min-w-0 break-words">{line.text}</span>
    </span>
  );
}

/** The Backup line of an open lineup row: the chosen name, "Auto: <name>" or "Auto", and one Change link (44px). */
export function SimBackupLine({ slot, starterName, locked, onChange }: { slot: SimSlotAutosub; starterName: string; locked?: boolean; onChange: () => void }) {
  const summary = backupSummary(slot);
  return (
    <div className="flex basis-full items-center justify-between gap-2" data-testid="backup-line">
      <span className="flex min-w-0 flex-col">
        <span className="text-caption font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>{BACKUP_LABEL}</span>
        <span className="break-words text-sm font-extrabold" style={{ color: "var(--color-text-primary)" }} data-testid="backup-text">{summary.text}</span>
      </span>
      {locked ? null : (
        <button
          type="button"
          onClick={onChange}
          aria-label={`${BACKUP_CHANGE} backup for ${starterName}`}
          className="inline-flex shrink-0 items-center justify-center px-2 text-sm font-bold"
          style={{ minHeight: "var(--touch-target-min)", minWidth: "var(--touch-target-min)", color: "var(--color-accent)", background: "none", border: 0 }}
          data-testid="backup-change"
        >
          {BACKUP_CHANGE}
        </button>
      )}
    </div>
  );
}

/** The existing player picker sheet, limited to bench players who fit the spot, plus "Automatic" (which sends null). */
export function SimBackupSheet({ starter, slotLabel, candidates, currentId, week, onPick, onClose }: { starter: SimGamePlayer; slotLabel: string; candidates: SimGamePlayer[]; currentId: string | null; week?: number | null; onPick: (backup: string | null) => void; onClose: () => void }) {
  return (
    <SimSheet title={`Choose a backup for ${slotLabel}`} onClose={onClose}>
      <p className="pr-10 text-lg font-extrabold">Backup for {starter.name}</p>
      <div className="flex flex-col pt-2">
        <ListRow
          title={BACKUP_AUTOMATIC}
          subtitle="The best bench player at this spot who plays"
          trailing={currentId == null ? <SimToneBadge label="Chosen" tone="accent" /> : undefined}
          onPress={() => onPick(null)}
          ariaLabel={`${BACKUP_AUTOMATIC}${currentId == null ? ", chosen" : ""}`}
          testId="backup-automatic"
        />
        {candidates.length === 0 ? (
          <p className="pt-2 text-sm" style={{ color: "var(--color-text-muted)" }}>{BACKUP_SHEET_EMPTY}</p>
        ) : (
          candidates.map((player) => (
            <SimRosterLine
              key={player.id}
              player={player}
              week={week}
              trailing={
                <Button size="sm" disabled={player.id === currentId} aria-label={`${player.id === currentId ? "Chosen" : "Pick"} ${player.name}`} onClick={() => onPick(player.id)}>
                  {player.id === currentId ? "Chosen" : "Pick"}
                </Button>
              }
            />
          ))
        )}
      </div>
    </SimSheet>
  );
}

/** A recap row's autosub words: a green "Sub" tag and "In for M. Ross, out (ankle)", or "No sub available". Nothing for any other row. */
export function SimRecapSubNote({ row }: { row: SimRecapSubFields }) {
  const auto = recapRowAutosub(row);
  if (!auto) return null;
  return (
    <p className="flex flex-wrap items-center gap-1.5 pb-1 text-label font-semibold leading-snug" data-testid="recap-sub-note" style={{ color: auto.tone === "success" ? "var(--color-success)" : "var(--color-text-secondary)" }}>
      {auto.tag ? <SimToneBadge label={auto.tag} tone="success" /> : null}
      <span className="min-w-0 break-words">{auto.note}</span>
    </p>
  );
}
