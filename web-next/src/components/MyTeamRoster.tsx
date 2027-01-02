"use client";

import { useState, type ReactNode } from "react";

import { HighlightTarget } from "@/components/HighlightTarget";
import { TeamAvatar } from "@/components/TeamAvatar";
import { InjuryChip } from "@/components/InjuryChip";
import { HeroCard } from "@/components/ui/HeroCard";
import { IconTile } from "@/components/ui/ExpandHeader";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { Collapse } from "@/components/ui/Presence";
import { SectionTitle } from "@/components/ui/TitleKit";
import { biggestNeedView, myTeamHeroView, rosterRowView, playersCountLabel, seeAllLabel, topCountLabel, type RosterPlayerLike, type TeamRankingLike } from "@/lib/myTeamView";
import { Icon } from "@/components/ui/Icon";
import { metaPartsFromLine } from "@/lib/playerMetaFit";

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
  primary,
}: {
  leagueId: string;
  leagueName: string;
  ranking: TeamRankingLike | null;
  leagueSize: number;
  roster: ReadonlyArray<{ age?: number | null }>;
  need: { value: string; note: string; framing?: "current" | "offseason" } | null | undefined;
  needPosition: string | null;
  /** The one hero button: "Find RB help" (waivers) with a named need, else trade ideas. */
  primary: { label: string; href: string } | null;
}) {
  const view = myTeamHeroView({ ranking, leagueSize, roster });
  const needView = biggestNeedView(need, needPosition);
  return (
    <HeroCard
      testId="team-hero"
      kicker={view.kicker ?? undefined}
      title={view.title}
      // team-tap-exempt: the user's own team hero card, there is no other team sheet to open
      leading={<TeamAvatar name={ranking?.team_name || leagueName} avatarUrl={ranking?.avatar_url} seat={ranking?.roster_id} size={48} />}
      tag={view.tag ?? undefined}
      stats={view.tiles.map((t) => ({ value: t.value, label: t.label }))}
      primaryLabel={primary?.label}
      primaryHref={primary?.href}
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
    </HeroCard>
  );
}

/**
 * A glass list of PhotoRows under a SectionTitle. `collapsible` shows the top `shownCount` rows and a "See all N ..." row
 * expands the rest in place (shared Collapse: height + opacity on --ease-out, instant under Reduce Motion).
 */
export function RosterSection({
  title,
  players,
  keeperIds,
  highlightPlayerId,
  collapsible = false,
  shownCount = 3,
  noun = "starters",
  showValue = false,
  onOpen,
  notes,
  after,
  testId,
}: {
  title: string;
  players: ReadonlyArray<RosterPlayerLike>;
  keeperIds?: ReadonlySet<string>;
  highlightPlayerId?: string;
  collapsible?: boolean;
  /** How many rows show while collapsed. */
  shownCount?: number;
  noun?: "starters" | "bench players";
  /** Rows without an overall rating (IDP) show the model value instead. */
  showValue?: boolean;
  onOpen: (player: RosterPlayerLike) => void;
  notes?: ReactNode;
  /** Sits under the list: the section's one action (Fix lineup). */
  after?: ReactNode;
  testId: string;
}) {
  const hiddenHighlight = collapsible && highlightPlayerId ? players.findIndex((p) => p.player_id === highlightPlayerId) >= shownCount : false;
  const [open, setOpen] = useState(hiddenHighlight);
  const label = collapsible ? topCountLabel(players.length, shownCount) : playersCountLabel(players.length);
  const canExpand = collapsible && players.length > shownCount;
  const head = canExpand ? players.slice(0, shownCount) : players;
  const rest = canExpand ? players.slice(shownCount) : [];
  const renderRow = (player: RosterPlayerLike, last: boolean) => {
    const row = rosterRowView(player, { keeper: keeperIds?.has(player.player_id), valueFallback: showValue });
    const isDefense = (player.position ?? "").toUpperCase() === "DEF";
    return (
      <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
        <PhotoRow
          title={row.title}
          metaParts={metaPartsFromLine(player.position, row.sub)}
          photo={{ playerId: isDefense ? null : player.player_id, name: player.name || "Player", position: player.position, team: player.team, tier: player.tier }}
          trailingValue={row.trailingValue}
          trailingLabel={row.trailingLabel}
          trailingNote={row.trailingNote}
          trailingTag={row.trailingTag ?? undefined}
          trailingChip={row.trailingInjury ? <InjuryChip chip={row.trailingInjury} testId="roster-injury-chip" /> : undefined}
          onPress={isDefense ? undefined : () => onOpen(player)}
          last={last}
        />
      </HighlightTarget>
    );
  };
  const expandLabel = seeAllLabel(noun, players.length, shownCount, open);
  return (
    <section className="flex flex-col gap-2" data-testid={testId} aria-label={title}>
      <SectionTitle icon="roster" topic="team" right={label ? <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{open && canExpand ? `all ${players.length}` : label}</span> : null}>{title}</SectionTitle>
      {notes}
      <div className="glass-surface enter-list flex flex-col px-3">
        {head.map((player, i) => renderRow(player, !canExpand && i === head.length - 1))}
        {canExpand ? (
          <>
            <Collapse open={open}>{rest.map((player) => renderRow(player, false))}</Collapse>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              data-testid={`${testId}-expand`}
              className="flex w-full items-center justify-between text-body-sm font-semibold"
              style={{ minHeight: 48, background: "none", border: "none", color: "var(--color-accent)", cursor: "pointer" }}
            >
              <span>{expandLabel}</span>
              <span className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
                {open ? null : label}
                <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
              </span>
            </button>
          </>
        ) : null}
      </div>
      {after}
    </section>
  );
}
