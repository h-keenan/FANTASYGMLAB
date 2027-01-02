"use client";

import { playerSurname } from "@/lib/playerNameDisplay";
import { AccentCard } from "@/components/AccentCard";
import { PositionBadge } from "@/components/PositionBadge";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { simToneColor } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import type { SimLeagueRosterTeam } from "@/lib/simGame";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { simPlayerAnatomyRef } from "@/lib/simGame";
import { simTeamChips, simTeamRecordLine } from "@/lib/simLeagueRosters";
import { simGradeOf } from "@/lib/simGrade";
import { LetterGrade } from "@/components/ui/LetterGrade";

/**
 * THE Fantasy Sim team card: who a team is and who it has, at a glance. Used by the League tab's Teams view and
 * the Trade tab's partner list (mobile twin: mobile/src/components/SimTeamCard.tsx). Crest, name, record and
 * rank, the team's top assets with their value, and what it needs vs where it is deep as position chips.
 * The whole card is one tap target (no nested buttons); `footer` is for non-interactive extras only.
 */
export function SimTeamCard({
  team,
  onOpen,
  selected = false,
  openLabel,
  compact = false,
  trailing,
  dense = false,
}: {
  team: SimLeagueRosterTeam;
  onOpen?: (teamId: string) => void;
  selected?: boolean;
  openLabel?: string;
  /** Hide the top assets (the partner card once a partner is chosen). */
  compact?: boolean;
  trailing?: React.ReactNode;
  /** Pickers: the top assets run in one wrapping strip (position, surname, OVR) instead of one row each. */
  dense?: boolean;
}) {
  const assetOff = onOpen ? "the whole team card is one tap target that opens the team" : undefined;
  const chips = simTeamChips(team);
  const accent = selected || team.is_you ? "var(--color-accent)" : typeof team.power_rank === "number" && team.power_rank <= 3 ? "var(--color-success)" : "var(--color-border-strong)";
  const body = (
    <AccentCard accent={accent} compact as="div" data-testid="sim-team-card">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <SimTeamLogo name={team.name} seat={team.team_id} size="row" />
          <span className="flex min-w-0 flex-col text-left">
            <span className="break-words text-sm font-extrabold leading-tight">
              {team.name}
              {team.is_you ? " (you)" : ""}
            </span>
            <span className="text-xs tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{simTeamRecordLine(team)}</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {typeof team.power_rank === "number" ? <ToneBadge label={`Power #${team.power_rank}`} color={team.power_rank <= 3 ? "var(--color-success)" : "var(--color-text-secondary)"} size="xs" /> : null}
          {trailing}
        </span>
      </div>
      {compact ? null : (
        <ul className={dense ? "flex flex-wrap gap-x-3 gap-y-1" : "flex flex-col gap-1"} aria-label={`${team.name} top assets`}>
          {team.top_assets.map((p) => dense ? (
            <li key={p.id} className="flex items-center gap-1 text-xs">
              <PlayerAvatarSlot player={simPlayerAnatomyRef(p)} tier="dense" nonInteractive={assetOff ?? "dense strip: the avatar sits beside a surname, tapped via the card"} />
              <PositionBadge position={p.pos} />
              <span className="font-bold">{playerSurname(p.name)}</span>
              <LetterGrade grade={simGradeOf(p)} size="sm" />
            </li>
          ) : (
            <li key={p.id} className="text-xs">
              <CompactPlayerCard player={simPlayerAnatomyRef(p)} nonInteractive={assetOff} testId="sim-team-asset" trailing={<LetterGrade grade={simGradeOf(p)} size="sm" />} />
            </li>
          ))}
        </ul>
      )}
      {chips.length > 0 ? (
        <ul className="flex flex-wrap gap-1" aria-label="Needs and depth">
          {chips.map((c) => (
            <li key={c.key}>
              <ToneBadge label={c.label} color={simToneColor(c.tone)} size="xs" />
            </li>
          ))}
        </ul>
      ) : null}
    </AccentCard>
  );
  if (!onOpen) return body;
  return (
    <button
      type="button"
      className="block w-full text-left"
      style={{ minHeight: "var(--touch-target-min)" }}
      aria-pressed={selected || undefined}
      onClick={() => onOpen(team.team_id)}
    >
      {body}
      <span className="sr-only">. {openLabel ?? "Open roster"}</span>
    </button>
  );
}
