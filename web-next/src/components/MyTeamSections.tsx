"use client";

import { PlayerAccordionRow } from "@/components/ui/PlayerAccordionRow";
import { badgeFromInjury, type BadgeInput } from "@/lib/playerBadges";
import { ToneBadge } from "@/components/ToneBadge";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import type { KeeperPlayerInfo, LineupPlayer } from "@/lib/api";
import { lineupRole } from "@/lib/computedSurface";
import { lineupIneligibleTag } from "@/lib/myTeamPresentation";

function surplusText(info: KeeperPlayerInfo | undefined): string | null {
  if (!info || info.surplus == null || info.cost_round == null) return null;
  return `${info.kept_round ? "Kept" : "Est."} R${info.cost_round} · ${info.surplus > 0 ? "+" : ""}${info.surplus}`;
}

function badgeLabel(player: LineupPlayer, showSlot: boolean): string | null | undefined {
  if (!showSlot || !player.slot || player.slot === "BENCH") return player.position;
  if (player.slot === "IDP_FLEX") return "IDP";
  return player.slot === "SUPER_FLEX" ? "SF" : player.slot.replace("_", " ");
}

export function RosterRow({
  player,
  keeper,
  muted,
  showSlot,
  open,
  onToggle,
}: {
  player: LineupPlayer;
  keeper?: KeeperPlayerInfo;
  muted: boolean;
  showSlot: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { openPlayer } = usePlayerQuickView();
  const identity = { ...player, sourceLabel: "My Team" };
  // A team defense has no player record behind it: no Quick View, no OVR.
  const isTeamDefense = (player.position || "").toUpperCase() === "DEF";
  const ineligibleTag = lineupIneligibleTag(player);
  const surplus = surplusText(keeper);
  const injuryKind = badgeFromInjury(player.injury_label);
  return (
    <PlayerAccordionRow
      player={{ id: isTeamDefense ? null : player.player_id, name: player.name || "Unknown player", position: player.position, team: player.team || "FA", age: player.age, tier: player.tier }}
      mode="desk"
      value={player.score ?? null}
      ovr={isTeamDefense ? null : player.overall_rating}
      positionRank={isTeamDefense ? null : player.position_rank}
      ppg={isTeamDefense ? null : player.ppg}
      role={lineupRole(player)}
      positionLabel={badgeLabel(player, showSlot)}
      badges={injuryKind ? [{ kind: injuryKind, detail: player.injury_label } as BadgeInput] : []}
      open={open}
      onToggle={onToggle}
      onOpenProfile={isTeamDefense ? undefined : () => openPlayer(identity)}
      testId={muted ? "roster-row-muted" : "roster-row"}
    >
      {ineligibleTag || keeper?.is_keeper || surplus ? (
        <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {ineligibleTag ? <span className="font-bold" style={{ color: "var(--color-warning)" }}>{ineligibleTag}</span> : null}
          {keeper?.is_keeper ? (
            <span className="ml-1">
              <ToneBadge label="Keeper" color="var(--color-information)" />
            </span>
          ) : null}
          {surplus ? ` ${surplus}` : ""}
        </p>
      ) : null}
    </PlayerAccordionRow>
  );
}

export interface RosterTab {
  value: "starters" | "bench" | "ir" | "taxi" | "idp";
  label: string;
  players: LineupPlayer[];
  /** Slot labels (FLEX, SF) replace the position badge on this tab. */
  showSlot?: boolean;
  muted?: boolean;
}

export const COMPOSITION_COLOR: Record<string, string> = {
  starters: "var(--color-accent)",
  roster: "var(--color-accent)",
  bench: "color-mix(in srgb, var(--color-accent) 50%, transparent)",
  ir: "var(--color-warning)",
  taxi: "var(--color-text-muted)",
};
