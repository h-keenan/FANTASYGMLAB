"use client";

import Link from "next/link";

import { swapHref } from "@/components/TodayOverview";
import { HeroCard } from "@/components/ui/HeroCard";
import { CompactModule } from "@/components/ui/CompactModule";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { SectionHeading } from "@/components/SectionHeading";
import type { Decision } from "@/lib/decisionQueue";
import { TODAY_COPY, todayAlsoRows, todayDoFirstView, type TodayHeroPlayer } from "@/lib/todayHeroView";
import type { OverviewRow } from "@/lib/todayOverview";
import { thisWeekHref } from "@/lib/thisWeek";
import { Icon } from "@/components/ui/Icon";

/** Where a ranked decision's one button opens. Mobile twin: components/TodayDoFirst.tsx (decisionRoute). */
export function decisionHref(d: Decision, leagueId: string, leagueName: string): string {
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
      {view.reason ? (
        <p className="text-body" style={{ color: "var(--color-text-primary)" }} data-testid="today-do-first-reason">
          {view.reason}
        </p>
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
    <section className="flex flex-col gap-2" data-testid="today-also">
      <SectionHeading>{TODAY_COPY.alsoToday}</SectionHeading>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((row, i) => (
          <li key={row.key} className="glass-surface p-3">
            <Link href={decisionHref(decisions[i], leagueId, leagueName)} className="flex items-center gap-3" style={{ minHeight: "var(--touch-target-min)", color: "inherit", textDecoration: "none" }} data-testid="today-also-row">
              {row.lead ? <PlayerAvatarSlot player={ref(row.lead)} tier="row" nonInteractive="the row is the link" /> : null}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-bold">{row.title}</span>
                <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
                  {row.tag}
                  {row.detail ? ` · ${row.detail}` : ""}
                </span>
              </span>
              <span aria-hidden="true" style={{ color: "var(--color-accent)" }}><Icon name="arrow-right" size="md" /></span>
            </Link>
          </li>
        ))}
      </ul>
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
      parts={handled.map((r, i) => ({ key: r.key, text: r.status, strong: i === 0 }))}
    >
      <ul className="m-0 flex list-none flex-col p-0">
        {handled.map((r, i) => (
          <li key={r.key} className="flex flex-col py-2" style={i > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined} data-testid="today-all-clear-row">
            <span className="text-body font-bold">{r.status}</span>
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{r.label}{r.note ? ` · ${r.note}` : ""}</span>
          </li>
        ))}
      </ul>
    </CompactModule>
  );
}
