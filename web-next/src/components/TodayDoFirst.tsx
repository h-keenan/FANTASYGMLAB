"use client";

import { swapHref } from "@/components/TodayOverview";
import { HeroCard } from "@/components/ui/HeroCard";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { SectionHeading } from "@/components/SectionHeading";
import type { Decision } from "@/lib/decisionQueue";
import { TODAY_COPY, todayAlsoRows, todayAlsoSub, todayDoFirstView, todayHandledSub, type TodayHeroPlayer } from "@/lib/todayHeroView";
import type { OverviewRow } from "@/lib/todayOverview";
import { thisWeekHref } from "@/lib/thisWeek";
import { availableLeagueHref } from "@/lib/leaguePlatform";
import { ListRow, Surface } from "@/components/ui/kit";

/** Where a ranked decision's one button opens. Mobile twin: components/TodayDoFirst.tsx (decisionRoute). */
export function decisionHref(d: Decision, leagueId: string, leagueName: string): string {
  // A page this league cannot open (an imported league has no Waivers, Trade Ideas or GM Plan) lands on My Team instead.
  return availableLeagueHref(rawDecisionHref(d, leagueId, leagueName)) ?? `/my-team/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
}

function rawDecisionHref(d: Decision, leagueId: string, leagueName: string): string {
  const p = d.primary;
  if (d.kind === "lineup" && d.swaps[0]) return swapHref(d.swaps[0], leagueId, leagueName);
  if (p.target === "matchup") return thisWeekHref("matchup", leagueId, leagueName);
  if (p.target === "waivers") return thisWeekHref("waivers", leagueId, leagueName, p.playerId ?? "");
  if (p.target === "trade_hub") return thisWeekHref("trade_hub", leagueId, leagueName, p.playerId ?? "");
  if (p.target === "draft_center") return thisWeekHref("draft_center", leagueId, leagueName);
  if (p.target === "live_draft") return thisWeekHref("live_draft", leagueId, leagueName);
  return `/gm-plan/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
}

const ref = (p: TodayHeroPlayer) => ({ id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier });

/**
 * "Do this first": the top-ranked action (lib/decisionQueue.ts score) as ONE hero card: its photo, the action as a
 * sentence, the money figure in green, and the FULL reason (no clamp, no ellipsis). Same shape for every kind, so the
 * game-day and offseason variants later only supply a different decision. Mobile twin: components/TodayDoFirst.tsx.
 */
export function TodayDoFirstCard({ decision, href, bidLine }: { decision: Decision; href: string; bidLine?: string | null }) {
  const view = todayDoFirstView(decision, bidLine);
  return (
    <HeroCard
      kicker={view.kicker}
      title={view.title}
      subtitle={view.subtitle ?? undefined}
      leading={view.lead ? <PlayerAvatarSlot player={ref(view.lead)} tier="sheet" eager /> : undefined}
      stats={view.bid ? [{ value: view.bid.value, label: view.bid.label, money: true }] : undefined}
      primaryLabel={view.primaryLabel}
      primaryHref={href}
      testId="today-do-first"
    >
      {view.reasonLines.length > 0 ? (
        <div className="flex flex-col gap-[var(--title-gap)]" data-testid="today-do-first-reason">
          {view.reasonLines.map((line, i) => (
            <p key={i} className="text-body" style={{ color: "var(--color-text-primary)" }}>
              {line}
            </p>
          ))}
        </div>
      ) : null}
      {view.covers ? (
        <div className="flex items-center gap-3 p-2" style={{ borderRadius: "var(--radius-md, 14px)", background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)" }} data-testid="today-do-first-covers">
          <PlayerAvatarSlot player={ref(view.covers.player)} tier="row" nonInteractive="context line" />
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            {view.covers.note}: {view.covers.player.name}
          </p>
        </div>
      ) : null}
    </HeroCard>
  );
}

/** "Also today": the next ranked actions after the hero, compact (photo, sentence, one reason line, one link). */
export function TodayAlsoSection({ decisions, leagueId, leagueName }: { decisions: ReadonlyArray<Decision>; leagueId: string; leagueName: string }) {
  const rows = todayAlsoRows(decisions, 3);
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-[var(--heading-gap)]" data-testid="today-also">
      <SectionHeading icon="feed" topic="today">{TODAY_COPY.alsoToday}</SectionHeading>
      <Surface padding="none">
        {rows.map((row, i) => (
          <ListRow
            key={row.key}
            href={decisionHref(decisions[i], leagueId, leagueName)}
            avatar={row.lead ? <PlayerAvatarSlot player={ref(row.lead)} tier="row" nonInteractive="the row is the link" /> : undefined}
            title={row.title}
            subtitle={todayAlsoSub(row)}
            ariaLabel={`${row.title}. ${row.tag}`}
            testId="today-also-row"
          />
        ))}
      </Surface>
    </section>
  );
}

/** The rows that are already handled (an `ok` overview row that is not a standing or a feed), for the one "All clear" group. */
export function handledRows(rows: ReadonlyArray<OverviewRow>): OverviewRow[] {
  return rows.filter((r) => r.state === "ok" && r.key !== "playoffs" && r.key !== "news");
}

/** ONE collapsed group that folds everything already handled, compact; tap to expand. Renders nothing when nothing is handled. */
export function TodayAllClear({ rows }: { rows: ReadonlyArray<OverviewRow> }) {
  const handled = handledRows(rows);
  if (handled.length === 0) return null;
  return (
    <CompactModule
      id="today.all_clear"
      testId="today-all-clear"
      title={TODAY_COPY.allClear}
      icon="today"
      tone="success"
      value={`${handled.length} handled`}
      // The first row in words and a count for the rest (every row is in the open group), so the closed line stays short on a narrow phone.
      parts={[{ key: handled[0].key, text: handled[0].status, strong: true }, handled.length > 1 ? { key: "more", text: `+${handled.length - 1} more`, tone: "muted" as const } : null]}
    >
      <div>
        {handled.map((r) => (
          <ListRow key={r.key} title={r.status} subtitle={todayHandledSub(r)} testId="today-all-clear-row" />
        ))}
      </div>
    </CompactModule>
  );
}
