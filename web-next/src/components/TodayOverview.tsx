"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { FreeLimitNote } from "@/components/FreeLimitNote";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { InfoMark } from "@/components/ui/InfoMark";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { TRADES_BLOCK_COPY } from "@/lib/dashboardLayout";
import { ExpandRow, ExpandRowGroup } from "@/components/ui/ExpandRow";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { markAlertReadSynced } from "@/lib/alertReadSync";
import { thisWeekHref } from "@/lib/thisWeek";
import { matchupPlanParams } from "@/lib/todayView";
import type { DecisionSwap } from "@/lib/decisionQueue";
import type { OverviewAction, OverviewDetail, OverviewPlayer, OverviewRow, OverviewState, TodayOverview as Overview } from "@/lib/todayOverview";
import { ALERTS_SECTION_HASH } from "@/components/DashboardAlerts";

/** The Matchup page with its lineup planner already on this swap (or on every suggested move when `swap` is null). */
export function swapHref(swap: Pick<DecisionSwap, "out" | "replacement"> | null, leagueId: string, leagueName: string): string {
  const params = new URLSearchParams({ name: leagueName, ...matchupPlanParams(swap) });
  return `/matchup/${encodeURIComponent(leagueId)}?${params.toString()}`;
}

const STATE_COLOR: Record<OverviewState, string> = { ok: "var(--color-success)", act: "var(--color-warning)", muted: "var(--color-text-muted)" };
const STATE_GLYPH: Record<OverviewState, string> = { ok: "✓", act: "!", muted: "–" };
const STATE_NAME: Record<OverviewState, string> = { ok: "Handled", act: "Needs action", muted: "Unavailable" };

/** The row's status mark: green check = handled, amber ! = act, grey dash = unavailable. Never red. */
function StateMark({ state }: { state: OverviewState }) {
  return (
    <span
      role="img"
      aria-label={STATE_NAME[state]}
      data-testid="overview-state"
      data-state={state}
      className="inline-flex shrink-0 items-center justify-center text-xs font-extrabold"
      style={{ width: 22, height: 22, borderRadius: "var(--radius-pill)", color: STATE_COLOR[state], border: `1px solid ${STATE_COLOR[state]}`, background: `color-mix(in srgb, ${STATE_COLOR[state]} 12%, transparent)` }}
    >
      {STATE_GLYPH[state]}
    </span>
  );
}

function ref(p: OverviewPlayer) {
  return { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier };
}

function actionHref(a: OverviewAction, leagueId: string, leagueName: string, tradeHref: string): string {
  const id = encodeURIComponent(leagueId);
  const query = `?name=${encodeURIComponent(leagueName)}`;
  switch (a.target) {
    case "matchup":
      return swapHref(a.swap, leagueId, leagueName);
    case "waivers":
      return thisWeekHref("waivers", leagueId, leagueName, a.playerId ?? "");
    case "trade_hub":
      return tradeHref;
    case "gm_plan":
      return `/gm-plan/${id}${query}`;
    case "my_team":
      return `/my-team/${id}${query}`;
    default:
      return a.link ?? "#";
  }
}

function DetailLine({ d, leagueId, leagueName }: { d: OverviewDetail; leagueId: string; leagueName: string }) {
  return (
    <div className="flex items-center gap-2" data-testid="overview-detail">
      {d.player ? <PlayerAvatarSlot player={ref(d.player)} tier="row" /> : null}
      <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {d.text}
      </span>
      {d.swap ? (
        <ButtonLink href={swapHref(d.swap, leagueId, leagueName)} variant="secondary" size="sm" aria-label={`Swap: ${d.text}`} data-testid="overview-detail-action">
          Swap
        </ButtonLink>
      ) : null}
    </div>
  );
}

function OverviewRowView({ r, leagueId, leagueName, userId, tradeHref, body, forceOpen }: { r: OverviewRow; leagueId: string; leagueName: string; userId: string; tradeHref: string; body?: ReactNode; forceOpen?: boolean }) {
  const a = r.action;
  const href = a ? actionHref(a, leagueId, leagueName, tradeHref) : null;
  const external = a?.target === "link";
  const hasDetails = r.details.length > 0 || body != null;
  return (
    <ExpandRow
      defaultOpen={forceOpen}
      id={r.key === "news" ? ALERTS_SECTION_HASH : undefined}
      testId={`overview-${r.key}`}
      label={`${r.label}: ${r.status}`}
      leading={
        <span className="flex shrink-0 items-center gap-1.5">
          <StateMark state={r.state} />
          {r.players.map((p) => (
            <PlayerAvatarSlot key={p.id ?? p.name} player={ref(p)} tier="row" nonInteractive="the row's toggle is the tap target" />
          ))}
          {r.drop ? (
            <>
              <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}>&rarr;</span>
              <PlayerAvatarSlot player={ref(r.drop)} tier="row" nonInteractive="the row's toggle is the tap target" />
            </>
          ) : null}
        </span>
      }
      title={<span className="line-clamp-2" style={{ color: r.state === "muted" ? "var(--color-text-secondary)" : undefined }}>{r.status}</span>}
      caption={
        <>
          <span className="font-extrabold uppercase" style={{ letterSpacing: "var(--letter-spacing-badge)" }}>{r.label}</span>
          {r.note ? ` · ${r.note}` : null}
        </>
      }
      action={
        a && href ? (
          <ButtonLink
            href={href}
            variant={r.state === "act" ? "primary" : "secondary"}
            size="sm"
            aria-label={`${a.label}: ${r.status}`}
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            onClick={a.alertKey ? () => void markAlertReadSynced(userId, leagueId, a.alertKey as string) : undefined}
            data-testid="overview-primary"
          >
            {a.label}
          </ButtonLink>
        ) : undefined
      }
    >
      {hasDetails ? (
        <>
          {r.details.map((d, i) => (
            <DetailLine key={`${d.text}-${i}`} d={d} leagueId={leagueId} leagueName={leagueName} />
          ))}
          {body}
        </>
      ) : null}
    </ExpandRow>
  );
}

/**
 * Today's "This week" overview (docs/ui-patterns.md, "This week overview"): ALWAYS the same six rows (Lineup, Waiver adds,
 * Trades, News, Next week, Playoffs) under the matchup card; each is a status mark, a label, one line, avatars where a
 * player is involved and at most one action. Rows never disappear: unavailable data is a muted reason. What the rows do not
 * cover (injury, draft and other briefing decisions) sits behind "See all" -> GM Plan. The model is lib/todayOverview.ts
 * (byte-identical twin of the app's). `newsBody` is the full roster-news feed behind the News row's tap (`#alerts` opens it).
 * Mobile twin: components/TodayOverview.tsx.
 */
export function TodayOverview({
  overview,
  leagueId,
  leagueName,
  userId,
  tradeHref,
  newsBody,
  pending = false,
  proUpsell,
  entitlement,
}: {
  overview: Overview;
  leagueId: string;
  leagueName: string;
  userId: string;
  /** Where the Trades row's View opens (the best idea's page, or Trade Hub). */
  tradeHref: string;
  newsBody?: ReactNode;
  /** The matchup read has not settled: hold the place so nothing jumps when the rows fill in. */
  pending?: boolean;
  proUpsell?: { hidden: number } | null;
  entitlement?: { is_premium: boolean; visible_count: number; hidden_count: number; free_limit?: number };
}) {
  const copy = useExperienceCopy();
  const [hashOpen, setHashOpen] = useState(false);
  // `#alerts` (the retired Alerts route, the header bell) opens the News row and brings it into view.
  useEffect(() => {
    const check = () => {
      if (window.location.hash !== `#${ALERTS_SECTION_HASH}`) return;
      setHashOpen(true);
      document.getElementById(ALERTS_SECTION_HASH)?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);

  if (pending) {
    return (
      <section aria-busy="true" data-testid="today-overview-loading">
        <SkeletonCard lines={6} style={{ minHeight: 280 }} />
      </section>
    );
  }
  const planHref = `/gm-plan/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
  const { overflow } = overview;
  const act = overview.rows.some((r) => r.state === "act");
  return (
    <section className="flex flex-col gap-2" aria-labelledby="today-overview-heading" data-testid="today-overview" data-fgl-dashboard-useful="true" data-fgl-this-week="true" data-fgl-dashboard-complete="true">
      <SectionHeading
        id="today-overview-heading"
        help={<InfoMark label="your week at a glance" lines={[copy.help("dashboardGamePlan"), overview.rows.every((r) => r.state !== "act") ? copy.help("dashboardNothingUrgent") : null, overview.rows.some((r) => r.key === "trades" && r.state === "act") && copy.isBeginner ? TRADES_BLOCK_COPY.beginnerExplainer : null]} beginnerOnly />}
      >
        This week
      </SectionHeading>
      <ExpandRowGroup accent={act ? "var(--color-warning)" : "var(--color-success)"} testId="overview-rows">
        {overview.rows.map((r) => (
          // A `#alerts` visit remounts the News row open (ExpandRow owns its open state).
          <OverviewRowView key={r.key === "news" && hashOpen ? "news-open" : r.key} r={r} leagueId={leagueId} leagueName={leagueName} userId={userId} tradeHref={tradeHref} body={r.key === "news" ? newsBody : undefined} forceOpen={r.key === "news" && hashOpen} />
        ))}
      </ExpandRowGroup>
      <Link href={planHref} aria-label={overflow.count > 0 ? `See all ${overflow.count} more in the GM Plan` : "Open the full GM Plan"} className="tap-link flex min-w-0 items-center gap-2 text-sm font-bold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", textDecoration: "none" }} data-testid="overview-see-all">
        {overflow.count > 0 && overflow.lead ? (
          <span className="min-w-0 truncate font-normal" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-overflow-lead">
            {overflow.lead}
          </span>
        ) : null}
        <span className="shrink-0">{overflow.count > 0 ? `See all (${overflow.count}) →` : "Full GM Plan →"}</span>
      </Link>
      {proUpsell ? (
        <Link href="/premium" className="glass-surface flex items-center justify-between gap-2 px-3" style={{ minHeight: 44, border: "var(--border-width-default) solid var(--color-premium)", color: "inherit", textDecoration: "none" }} data-testid="more-moves-upsell">
          <span className="text-sm font-bold">
            {proUpsell.hidden} more move{proUpsell.hidden === 1 ? "" : "s"} on Pro
          </span>
          <span className="text-sm font-bold shrink-0" style={{ color: "var(--color-premium)" }}>
            Upgrade →
          </span>
        </Link>
      ) : entitlement ? (
        <FreeLimitNote kind="window" noun="next moves" limit={entitlement.free_limit} total={entitlement.visible_count + entitlement.hidden_count} shown={entitlement.visible_count} isPremium={entitlement.is_premium} />
      ) : null}
    </section>
  );
}
