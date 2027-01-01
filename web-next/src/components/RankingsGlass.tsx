"use client";

import { useState, type ElementType } from "react";

import { HeroCard } from "@/components/ui/HeroCard";
import { Collapse } from "@/components/ui/Presence";
import { SectionTitle } from "@/components/ui/TitleKit";
import { TeamAvatar } from "@/components/TeamAvatar";
import { Tag } from "@/components/ui/Tag";
import type { TeamRanking } from "@/lib/api";
import {
  RANKINGS_COPY,
  hasGap,
  moreTeamsLabel,
  orderTeams,
  rankingsHeroView,
  rankingsRowView,
  seeAllTeamsLabel,
  teamsCountLabel,
  topAndYou,
  type RankBarView,
  type RankingsView,
  type SeatChip,
} from "@/lib/leagueRankingsView";
import { Icon } from "@/components/ui/Icon";

/**
 * The League Rankings glass modules (twin of mobile/src/components/RankingsGlass.tsx; every sentence and figure comes from
 * lib/leagueRankingsView.ts): the "Your standing" hero (seat chips + rank bars) and the "Top 3 and you" list.
 */

const GREEN = "var(--color-success)";
const BAR_GREEN = `linear-gradient(90deg, color-mix(in srgb, ${GREEN} 60%, transparent), ${GREEN})`;
const BAR_NEUTRAL = "linear-gradient(90deg, color-mix(in srgb, var(--color-text-secondary) 45%, transparent), color-mix(in srgb, var(--color-text-secondary) 70%, transparent))";

function chipStyle(state: SeatChip["state"]): React.CSSProperties {
  if (state === "you") return { background: "var(--color-accent)", color: "var(--color-on-accent)" };
  if (state === "playoff") return { background: `color-mix(in srgb, ${GREEN} 22%, transparent)`, color: "var(--color-text-primary)" };
  return { background: "color-mix(in srgb, var(--color-text-primary) 7%, transparent)", color: "var(--color-text-secondary)" };
}

function Seats({ label, note, chips, testId }: { label: string; note: string; chips: SeatChip[]; testId: string }) {
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-body font-semibold" style={{ color: "var(--color-text-primary)" }}>{label}</span>
        <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{note}</span>
      </div>
      <ol className="m-0 flex list-none gap-1 p-0" aria-label={`${label} seats`}>
        {chips.map((chip) => (
          <li
            key={chip.n}
            aria-current={chip.state === "you" ? "true" : undefined}
            className="flex flex-1 items-center justify-center text-body-sm font-bold tabular-nums"
            style={{ minHeight: 30, minWidth: 0, borderRadius: "var(--radius-md, 10px)", ...chipStyle(chip.state) }}
          >
            {chip.n}
          </li>
        ))}
      </ol>
    </div>
  );
}

function RankBar({ bar }: { bar: RankBarView }) {
  const positive = bar.tone === "positive";
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid={`rank-bar-${bar.key}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-body-sm" style={{ color: "var(--color-text-primary)" }}>{bar.label}</span>
        <span className="text-body-sm font-bold" style={{ color: positive ? GREEN : "var(--color-text-secondary)" }}>{bar.rankText}</span>
      </div>
      <div role="progressbar" aria-label={`${bar.label} rank`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bar.fill * 100)} className="h-1.5 w-full overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "color-mix(in srgb, var(--color-text-primary) 8%, transparent)" }}>
        <span className="room-bar-fill block h-full" style={{ width: `${Math.round(bar.fill * 100)}%`, borderRadius: "var(--radius-pill)", background: positive ? BAR_GREEN : BAR_NEUTRAL }} />
      </div>
    </div>
  );
}

/** The one focal card: where you stand by record and by roster strength, plus how each part of the roster ranks. */
export function RankingsHero({ teams, myRosterId, playoffTeams, weekLabel, standingsAvailable }: { teams: TeamRanking[]; myRosterId: string; playoffTeams: number | null; weekLabel: string; standingsAvailable: boolean }) {
  const me = myRosterId ? teams.find((team) => team.roster_id === myRosterId) : undefined;
  if (!me) return null;
  const view = rankingsHeroView(me, teams.length, { playoffTeams, weekLabel, standingsAvailable });
  return (
    <section id="your-standing" className="scroll-mt-4" aria-label="Your standing" data-testid="your-standing">
      <HeroCard kicker={view.kicker} title={view.title} subtitle={view.subtitle}>
        {view.standingsSeat ? <Seats {...view.standingsSeat} testId="seats-standings" /> : null}
        <Seats {...view.powerSeat} testId="seats-power" />
        {view.playoffLine ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{view.playoffLine}</p> : null}
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          {view.bars.map((bar) => <RankBar key={bar.key} bar={bar} />)}
        </div>
      </HeroCard>
    </section>
  );
}

type OpenManager = (rosterId: string, teamName: string, ownerName: string | null, avatarUrl: string | null) => void;

function TeamRow({ team, view, total, myRosterId, onOpen, divider }: { team: TeamRanking; view: RankingsView; total: number; myRosterId: string; onOpen?: OpenManager; divider: boolean }) {
  const row = rankingsRowView(team, view, total, myRosterId);
  const green = row.tone === "positive";
  // No opener (an imported league has no team sheet): a plain row, not a button that goes nowhere.
  const Row: ElementType = onOpen ? "button" : "div";
  const press = onOpen
    ? { type: "button" as const, onClick: () => onOpen(team.roster_id, row.name, team.owner_name, team.avatar_url), "aria-label": `${row.name}, ${row.rankText}, ${row.metric} ${row.metricLabel}. Open manager profile` }
    : {};
  return (
    <Row
      {...press}
      data-testid={`rankings-row-${team.roster_id}`}
      className="flex w-full items-center gap-3 px-3 py-3 text-left"
      style={{
        cursor: onOpen ? "pointer" : undefined,
        borderRadius: row.mine ? "var(--radius-lg, 16px)" : undefined,
        border: row.mine ? "1px solid color-mix(in srgb, var(--color-accent) 70%, transparent)" : "none",
        background: row.mine ? "var(--color-accent-soft)" : "transparent",
        borderBottom: divider && !row.mine ? "var(--border-width-default) solid var(--color-border)" : undefined,
      }}
    >
      <span className="shrink-0 text-body font-bold tabular-nums" style={{ minWidth: "2.1rem", color: "var(--color-text-secondary)" }}>{row.rankText}</span>
      <TeamAvatar avatarUrl={team.avatar_url} name={row.name} size={40} ringColor={row.mine ? "var(--color-accent)" : "var(--color-border)"} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-body font-bold [overflow-wrap:anywhere]" style={{ color: "var(--color-text-primary)" }}>{row.name}</span>
          {row.mine ? <Tag label={RANKINGS_COPY.you} tone="positive" /> : null}
        </span>
        <span className="text-body-sm [overflow-wrap:anywhere]" style={{ color: "var(--color-text-secondary)" }}>{row.sub}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end text-right">
        <span className="text-title font-bold tabular-nums" style={{ color: green ? GREEN : "var(--color-text-primary)" }}>{row.metric}</span>
        <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{row.metricLabel}</span>
      </span>
    </Row>
  );
}

/** "Top 3 and you": the leaders and your own row, with a "See all N teams" row that expands the rest in place. */
export function TopAndYouList({ teams, view, myRosterId, onOpenManager }: { teams: TeamRanking[]; view: RankingsView; myRosterId: string; onOpenManager?: OpenManager }) {
  const [open, setOpen] = useState(false);
  const ordered = orderTeams(teams, view);
  const total = ordered.length;
  const { head, pinned, rest } = topAndYou(ordered, myRosterId);
  const canExpand = rest.length > 0;
  const gap = hasGap(ordered, pinned);
  return (
    <section className="flex flex-col gap-2" data-testid="top-and-you" aria-label={RANKINGS_COPY.topAndYou}>
      <SectionTitle icon="standings" topic="rankings" right={<span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{teamsCountLabel(total)}</span>}>{RANKINGS_COPY.topAndYou}</SectionTitle>
      <div className="glass-surface flex flex-col p-1">
        <div className="enter-list flex flex-col">
          {head.map((team, i) => <TeamRow key={team.roster_id} team={team} view={view} total={total} myRosterId={myRosterId} onOpen={onOpenManager} divider={i < head.length - 1 || open} />)}
        </div>
        {canExpand ? (
          <Collapse open={open}>
            <div className="flex flex-col">
              {rest.map((team, i) => <TeamRow key={team.roster_id} team={team} view={view} total={total} myRosterId={myRosterId} onOpen={onOpenManager} divider={i < rest.length - 1} />)}
            </div>
          </Collapse>
        ) : null}
        {!open && pinned ? (
          <>
            {gap ? <p className="py-1 text-center text-body-sm" aria-hidden="true" style={{ color: "var(--color-text-secondary)" }}>...</p> : null}
            <TeamRow team={pinned} view={view} total={total} myRosterId={myRosterId} onOpen={onOpenManager} divider={false} />
          </>
        ) : null}
        {canExpand ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            data-testid="rankings-expand"
            className="flex w-full items-center justify-between px-4 text-body-sm font-semibold"
            style={{ minHeight: 48, color: "var(--color-accent)", cursor: "pointer" }}
          >
            <span>{seeAllTeamsLabel(total, open)}</span>
            <span className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
              {open ? null : moreTeamsLabel(total)}
              <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
            </span>
          </button>
        ) : null}
      </div>
    </section>
  );
}
