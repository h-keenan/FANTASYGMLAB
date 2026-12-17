"use client";

import { useState, type ReactNode } from "react";

import { HighlightTarget } from "@/components/HighlightTarget";
import { LeagueCrest } from "@/components/LeagueCrest";
import { HeroCard } from "@/components/ui/HeroCard";
import { IconTile } from "@/components/ui/ExpandHeader";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { Tag } from "@/components/ui/Tag";
import { SectionTitle } from "@/components/ui/TitleKit";
import { biggestNeedView, myTeamHeroView, rosterRowView, startersCountLabel, playersCountLabel, tradeIdeasLabel, STARTERS_SHOWN, type RosterPlayerLike, type StrengthChip, type TeamRankingLike } from "@/lib/myTeamView";

/**
 * My Team's hero and roster sections (docs/ui-patterns.md, "My Team"): one HeroCard (crest, outlook tag, Record / Rank /
 * Avg age tiles, the biggest need with position-strength chips, one trade button) and Starters / Bench as PhotoRows.
 * Twin of mobile/src/components/MyTeamRoster.tsx; all copy and numbers come from lib/myTeamView.ts.
 */
export function TeamHero({
  leagueId,
  leagueName,
  ranking,
  leagueSize,
  roster,
  need,
  needPosition,
  chips,
  tradeHref,
}: {
  leagueId: string;
  leagueName: string;
  ranking: TeamRankingLike | null;
  leagueSize: number;
  roster: ReadonlyArray<{ age?: number | null }>;
  need: { value: string; note: string } | null | undefined;
  needPosition: string | null;
  chips: StrengthChip[];
  tradeHref: string | null;
}) {
  const view = myTeamHeroView({ ranking, leagueSize, roster });
  const needView = biggestNeedView(need, needPosition);
  return (
    <HeroCard
      testId="team-hero"
      kicker={view.kicker ?? undefined}
      title={view.title}
      leading={<LeagueCrest leagueId={leagueId} name={ranking?.team_name || leagueName} avatarUrl={ranking?.avatar_url} size={48} />}
      tag={view.tag ?? undefined}
      stats={view.tiles.map((t) => ({ value: t.value, label: t.label }))}
      primaryLabel={tradeHref ? tradeIdeasLabel(needView ? needPosition : null) : undefined}
      primaryHref={tradeHref ?? undefined}
    >
      {needView ? (
        <div className="flex items-start gap-3 p-3" data-testid="hero-need" style={{ borderRadius: "var(--radius-md, 14px)", background: "color-mix(in srgb, var(--color-warning) 12%, transparent)" }}>
          <IconTile icon="build" tone="warning" />
          <div className="min-w-0 flex-1">
            <p className="text-body font-bold" style={{ color: "var(--color-text-primary)" }}>{needView.title}</p>
            {needView.note ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{needView.note}</p> : null}
          </div>
        </div>
      ) : null}
      {chips.length > 0 ? (
        <div className="flex flex-wrap gap-2" data-testid="hero-chips">
          {chips.map((chip) => (
            <Tag key={chip.key} label={chip.label} tone={chip.tone} />
          ))}
        </div>
      ) : null}
    </HeroCard>
  );
}

/** A glass list of PhotoRows under a SectionTitle; `collapsible` shows the first few and expands on tap of the count. */
export function RosterSection({
  title,
  players,
  keeperIds,
  highlightPlayerId,
  collapsible = false,
  showValue = false,
  onOpen,
  notes,
  testId,
}: {
  title: string;
  players: ReadonlyArray<RosterPlayerLike>;
  keeperIds?: ReadonlySet<string>;
  highlightPlayerId?: string;
  collapsible?: boolean;
  /** Rows without an overall rating (IDP) show the model value instead. */
  showValue?: boolean;
  onOpen: (player: RosterPlayerLike) => void;
  notes?: ReactNode;
  testId: string;
}) {
  const hiddenHighlight = collapsible && highlightPlayerId ? players.findIndex((p) => p.player_id === highlightPlayerId) >= STARTERS_SHOWN : false;
  const [open, setOpen] = useState(hiddenHighlight);
  const label = collapsible ? startersCountLabel(players.length, open) : playersCountLabel(players.length);
  const shown = collapsible && !open ? players.slice(0, STARTERS_SHOWN) : players;
  return (
    <section className="flex flex-col gap-2" data-testid={testId} aria-label={title}>
      <SectionTitle
        right={
          label && collapsible ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-body-sm font-semibold" style={{ color: "var(--color-accent)", background: "none", border: "none", cursor: "pointer", minHeight: 44 }}>
              {label}
            </button>
          ) : label ? (
            <span className="text-body-sm font-semibold" style={{ color: "var(--color-accent)" }}>{label}</span>
          ) : null
        }
      >
        {title}
      </SectionTitle>
      {notes}
      <div className="glass-surface flex flex-col px-3">
        {shown.map((player, i) => {
          const row = rosterRowView(player, { keeper: keeperIds?.has(player.player_id), valueFallback: showValue });
          const isDefense = (player.position ?? "").toUpperCase() === "DEF";
          return (
            <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
              <PhotoRow
                title={row.title}
                sub={row.sub}
                photo={{ playerId: isDefense ? null : player.player_id, name: player.name || "Player", position: player.position, team: player.team, tier: player.tier }}
                trailingValue={row.trailingValue}
                trailingLabel={row.trailingLabel}
                trailingTag={row.trailingTag ?? undefined}
                onPress={isDefense ? undefined : () => onOpen(player)}
                last={i === shown.length - 1}
              />
            </HighlightTarget>
          );
        })}
      </div>
    </section>
  );
}

