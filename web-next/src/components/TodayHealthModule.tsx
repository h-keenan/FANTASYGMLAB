"use client";

import type { TeamSnapshot } from "@/lib/api";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerListRow } from "@/components/PlayerListRow";
import { usePlayerOpener } from "@/components/ui/PlayerOpenContext";
import { canOpenPlayer } from "@/lib/playerTap";
import { injuryChipView } from "@/lib/injuryChip";
import { TEAM_HEALTH_COPY, hasHealthContext, injuryImpactContextLine, teamHealthKeyInjuries, teamHealthTitle } from "@/lib/teamHealthView";

/**
 * Today's injury-impact block: why the health flag is up, and which players carry it. Same team_snapshot fields and
 * wording as the app's TeamHealthContextBlock (lib/teamHealthView.ts twin). Compact; taps open the detail.
 */
export function TodayHealthModule({ snapshot }: { snapshot: TeamSnapshot | null | undefined }) {
  const openPlayer = usePlayerOpener();
  if (!snapshot || !hasHealthContext(snapshot)) return null;
  const players = snapshot.top_injury_impact_players ?? [];
  const keyInjuries = teamHealthKeyInjuries(snapshot);
  const fallback = snapshot.top_injury_impact_summary?.trim() ?? "";
  const title = teamHealthTitle(snapshot);
  return (
    <div data-testid="today-health">
      <CompactModule
        id="today.health"
        title={title}
        label={title}
        icon="roster"
        tone="danger"
        wrapTitle
        wrapSummary
        parts={[{ key: "key", text: keyInjuries || fallback }]}
      >
        <div className="flex flex-col gap-2">
          {keyInjuries ? <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{keyInjuries}</p> : null}
          {players.length > 0 ? (
            <>
              <p className="m-0 text-caption font-bold" style={{ color: "var(--color-text-muted)" }}>
                {TEAM_HEALTH_COPY.drivingFlag}
              </p>
              {players.map((p, i) => {
                const chip = injuryChipView({ status: p.injury_status });
                return (
                  <PlayerListRow
                    key={`${p.player_id || p.name}-${i}`}
                    name={p.name}
                    position={p.position || null}
                    headshotId={p.player_id || null}
                    meta={[{ key: "team", text: p.team }, { key: "why", text: injuryImpactContextLine(p) }].filter((m) => m.text)}
                    chip={chip ? { label: chip.statusLabel, tone: chip.tone } : null}
                    hurt={Boolean(chip)}
                    // The row opens the player like the avatar does elsewhere; a row with no id stays plain.
                    onOpen={canOpenPlayer({ id: p.player_id, name: p.name }) ? () => openPlayer?.({ id: p.player_id, name: p.name, position: p.position, team: p.team }) : undefined}
                  />
                );
              })}
            </>
          ) : fallback ? (
            <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{fallback}</p>
          ) : null}
        </div>
      </CompactModule>
    </div>
  );
}
