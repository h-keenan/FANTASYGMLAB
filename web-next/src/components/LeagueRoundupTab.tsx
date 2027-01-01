"use client";

import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { Delta } from "@/components/ui/Delta";
import { roundupHero } from "@/lib/computedSurface";
import { useEffect, useState, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { PageControl } from "@/components/ui/PageControls";
import { ViewSelect } from "@/components/ui/ViewSelect";
import { PositionBadge } from "@/components/PositionBadge";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerLine } from "@/components/ui/PlayerLine";
import {
  api,
  type RoundupBeatStarterItem,
  type RoundupBenchCallout,
  type RoundupDecentBenchItem,
  type RoundupResponse,
  type RoundupSwap,
  type WeeklyRoundup,
} from "@/lib/api";
import { trackUse } from "@/lib/analytics";
import {
  BENCH_CARD_COPY,
  PREDICTABILITY_LABEL,
  beatMarginLabel,
  beatStarterNote,
  benchCardItems,
  calloutDetail,
  calloutNumbers,
  formatPoints,
  predictabilityColorVar,
  regretBarPercent,
  roundupReasonMessage,
  roundupWeeks,
  swapLine,
} from "@/lib/roundupPresentation";
import { Icon } from "@/components/ui/Icon";

/**
 * League Recaps > Roundup: your lineup against the best lineup you could have
 * set, for a completed week (GET .../roundup, modules/weekly_roundup.py).
 * Starters vs optimal, each missed swap with a foreseeable / coin flip /
 * unforeseeable tag, a takeaway, and the season bench-regret tally. Free
 * accounts get the headline numbers and the single biggest swap; Pro gets
 * the rest (the server withholds it). Mirrors mobile's RoundupPanel.
 */
export function LeagueRoundupTab({ leagueId, initialWeek }: { leagueId: string; initialWeek?: number }) {
  const [week, setWeek] = useState<number | undefined>(initialWeek);
  const [attempt, setAttempt] = useState(0);
  const key = `${leagueId}|${week ?? "latest"}|${attempt}`;
  // The latest settled request, tagged with its key: "loading" is derived (no
  // setState inside the effect) and a stale response never overwrites a newer one.
  const [settled, setSettled] = useState<{ key: string; data?: RoundupResponse; error?: string } | null>(null);
  // The last good answer is kept only for the league it was read for: another league never shows under this one.
  const [last, setLast] = useState<{ leagueId: string; data: RoundupResponse } | null>(null);
  const lastData = last?.leagueId === leagueId ? last.data : null;

  useEffect(() => {
    let cancelled = false;
    api
      .getLeagueRoundup(leagueId, week)
      .then((response) => {
        if (cancelled) return;
        setSettled({ key, data: response });
        setLast({ leagueId, data: response });
      })
      .catch((err) => {
        if (!cancelled) setSettled({ key, error: toUserErrorMessage(err, "Could not load your roundup.") });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, week, key]);

  const loading = settled?.key !== key;
  const data = settled?.key === key && settled.data ? settled.data : lastData;
  const error = settled?.key === key ? (settled.error ?? null) : null;

  if (error && !data) {
    return (
      <ErrorState bare message={error} onRetry={() => setAttempt((n) => n + 1)} />
    );
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading roundup">
        <SkeletonBlock height={28} width="50%" />
        <SkeletonBlock height={120} />
        <SkeletonBlock height={160} />
      </div>
    );
  }
  if (!data.roundup) {
    const message = roundupReasonMessage(data.reason);
    return <EmptyState title={message.title} subtitle={message.subtitle} />;
  }

  // A week that failed to load leaves the last good week on screen (named by its own week), with a strip and Retry.
  const failedWeek = error ? (week ?? data.week) : null;
  const weeks = roundupWeeks(data.max_completed_week);
  const selected = data.week;
  return (
    <div className="desk-grid flex flex-col gap-4" style={{ opacity: loading ? 0.6 : 1 }}>
      {failedWeek != null ? <div className="desk-span"><RefreshFailedStrip text={`Couldn't load week ${failedWeek}. Showing week ${data.week}.`} onRetry={() => setAttempt((n) => n + 1)} testId="roundup-week-failed" /></div> : null}
      {weeks.length > 1 ? (
        // The week select sits in the page's one control row, next to the view tabs.
        <PageControl>
          {/* view-select-ok: weeks (5+ and growing) */}
          <ViewSelect
            label="Roundup week"
            className="w-auto shrink-0"
            value={String(selected)}
            options={weeks.map((w) => ({ value: String(w), label: `Wk ${w}` }))}
            onChange={(value) => setWeek(Number(value))}
          />
        </PageControl>
      ) : null}
      <div className="desk-span">
        <RoundupSummary roundup={data.roundup} />
      </div>
      {data.roundup.bench_callout ? <BenchCallout callout={data.roundup.bench_callout} /> : null}
      <DecentBenchCard items={benchCardItems(data.roundup.bench_highlights?.decent)} />
      <BeatStarterCard items={benchCardItems(data.roundup.bench_highlights?.beat_starter)} />
      <SwapsSection roundup={data.roundup} isPremium={data.is_premium} />
      {data.is_premium && data.roundup.lineup.length > 0 ? <LineupSection roundup={data.roundup} /> : null}
      {data.is_premium && data.season ? <SeasonSection season={data.season} /> : null}
      {!data.is_premium && data.upsell ? (
        <AccentCard accent="var(--color-premium)" as="div" className="premium-glow-card">
          <p className="text-sm font-bold">{data.upsell.title}</p>
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {data.upsell.body}
          </p>
          <ButtonLink href="/premium" variant="primary" size="sm" onClick={() => trackUse("weekly_roundup", "upsell_tapped", { leagueId, tier: "free" })}>
            Upgrade to Pro <Icon name="arrow-right" size="sm" />
          </ButtonLink>
        </AccentCard>
      ) : null}
      <p className="desk-span text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="roundup-method">
        {data.method}
      </p>
    </div>
  );
}

function RoundupSummary({ roundup }: { roundup: WeeklyRoundup }) {
  return (
    <AccentCard accent="var(--color-accent)" as="section">
      <CardHeading kicker="Weekly roundup" title={`Week ${roundup.week}`} />
      <div className="grid grid-cols-3 gap-3 text-center">
        <Stat label="You scored" value={formatPoints(roundup.actual_points)} />
        <Stat label="Best possible" value={formatPoints(roundup.optimal_points)} />
        <Stat label="Left on bench" value={formatPoints(roundup.left_on_bench)} />
      </div>
      <p className="text-sm" style={{ color: "var(--color-text-primary)" }}>
        {roundup.takeaway}
      </p>
    </AccentCard>
  );
}

/** Sentence-case card title with a small muted lead-in (the roundup's own, so nothing here is all caps). */
function CardHeading({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
        {kicker}
      </span>
      <h2 style={{ font: "var(--type-app-section-title)", color: "var(--color-text-primary)" }}>{title}</h2>
    </div>
  );
}

function BenchCallout({ callout }: { callout: RoundupBenchCallout }) {
  const { lostBy, left } = calloutNumbers(callout);
  return (
    <AccentCard accent="var(--color-accent)" as="section" data-testid="bench-callout">
      <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
        {BENCH_CARD_COPY.calloutKicker}
      </span>
      <p className="text-base font-extrabold" style={{ color: "var(--color-text-primary)" }}>
        You lost by <span data-testid="callout-lost-by">{lostBy}</span> and left{" "}
        <span data-testid="callout-left" style={{ color: "var(--color-success)" }}>
          {left}
        </span>{" "}
        on the bench.
      </p>
      <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
        {calloutDetail(callout)}
      </p>
    </AccentCard>
  );
}

function BenchCard({ title, subtitle, testId, children }: { title: string; subtitle: string; testId: string; children: ReactNode }) {
  return (
    <section className="glass-surface flex flex-col gap-3 p-4" aria-label={title} data-testid={testId}>
      <div className="flex flex-col gap-1">
        <h2 style={{ font: "var(--type-app-section-title)", color: "var(--color-text-primary)" }}>{title}</h2>
        <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {subtitle}
        </p>
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function DecentBenchCard({ items }: { items: RoundupDecentBenchItem[] }) {
  if (items.length === 0) return null;
  return (
    <BenchCard title={BENCH_CARD_COPY.decent.title} subtitle={BENCH_CARD_COPY.decent.subtitle} testId="bench-card-decent">
      {items.map((item) => (
        <div key={item.player_id} className="glass-nested p-3" style={{ borderRadius: "var(--radius-md)" }} data-testid="bench-decent-row">
          <PlayerLine
            playerId={item.player_id}
            name={item.name}
            position={item.position}
            team={null}
            detail={item.rank_phrase}
            value={formatPoints(item.points)}
            valueTone="positive"
          />
        </div>
      ))}
    </BenchCard>
  );
}

function BeatStarterCard({ items }: { items: RoundupBeatStarterItem[] }) {
  if (items.length === 0) return null;
  return (
    <BenchCard title={BENCH_CARD_COPY.beat.title} subtitle={BENCH_CARD_COPY.beat.subtitle} testId="bench-card-beat">
      {items.map((item) => (
        <div key={item.player_id} className="glass-nested flex flex-col gap-2 p-3" style={{ borderRadius: "var(--radius-md)" }} data-testid="bench-beat-row">
          <PlayerLine
            playerId={item.player_id}
            name={item.name}
            position={item.position}
            detail="Bench"
            value={formatPoints(item.points)}
            valueTone="positive"
          />
          <div className="flex items-center justify-between gap-2 pt-2 text-xs" style={{ borderTop: "1px solid var(--glass-nested-border)" }}>
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <PlayerAvatarSlot player={{ id: item.beat.player_id, name: item.beat.name, position: item.beat.position }} tier="dense" />
              <span style={{ color: "var(--color-text-primary)" }}>{beatStarterNote(item)}</span>
            </span>
            <span className="shrink-0 font-bold" style={{ color: "var(--color-success)" }}>
              {beatMarginLabel(item)}
            </span>
          </div>
        </div>
      ))}
    </BenchCard>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xl font-extrabold" style={{ color: color ?? "var(--color-text-primary)" }}>
        {value}
      </span>
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        {label}
      </span>
    </div>
  );
}

function SwapsSection({ roundup, isPremium }: { roundup: WeeklyRoundup; isPremium: boolean }) {
  if (roundup.swaps.length === 0) {
    return (
      <p className="desk-span text-sm" style={{ color: "var(--color-text-muted)" }}>
        No swaps would have gained meaningful points this week.
      </p>
    );
  }
  const hidden = Math.max(0, (roundup.swaps_total ?? roundup.swaps.length) - roundup.swaps.length);
  return (
    <section className="flex flex-col gap-2" aria-label="Missed swaps">
      <SectionHeading sentenceCase>{isPremium ? "Missed swaps" : "Biggest miss"}</SectionHeading>
      {roundup.swaps.map((swap) => (
        <SwapCard key={`${swap.slot}-${swap.started.player_id}-${swap.benched.player_id}`} swap={swap} />
      ))}
      {hidden > 0 ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {hidden} more missed swap{hidden === 1 ? "" : "s"} with Pro.
        </p>
      ) : null}
    </section>
  );
}

function SwapCard({ swap }: { swap: RoundupSwap }) {
  const accent = predictabilityColorVar(swap.predictability);
  return (
    <AccentCard accent={accent} compact as="article">
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-xs font-extrabold"
          style={{ color: accent }}
          data-testid="swap-tag"
        >
          {PREDICTABILITY_LABEL[swap.predictability]}
        </span>
        <span className="text-sm font-extrabold" style={{ color: "var(--color-text-primary)" }}>
          +{formatPoints(swap.gain)} pts
        </span>
      </div>
      <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
        {swapLine(swap)}
      </p>
      <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
        <PositionBadge position={swap.slot} />
        <span>{swap.reason}</span>
      </div>
      {swap.started_projection && swap.benched_projection ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Projected before the week: {swap.started.name} {formatPoints(swap.started_projection.points)}, {swap.benched.name}{" "}
          {formatPoints(swap.benched_projection.points)}
        </p>
      ) : null}
    </AccentCard>
  );
}

function LineupSection({ roundup }: { roundup: WeeklyRoundup }) {
  return (
    <section className="flex flex-col gap-2" aria-label="Starters versus optimal lineup">
      <SectionHeading sentenceCase>Your lineup vs the best one</SectionHeading>
      <div className="glass-surface flex flex-col p-3 gap-1">
        <div className="grid grid-cols-[3.5rem_1fr_1fr] gap-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
          <span>Slot</span>
          <span>You started</span>
          <span>Best</span>
        </div>
        {roundup.lineup.map((row, index) => {
          const changed = row.actual.player_id !== row.optimal.player_id;
          return (
            <div key={`${row.slot}-${index}`} className="grid grid-cols-[3.5rem_1fr_1fr] gap-2 items-center text-sm">
              <PositionBadge position={row.slot} />
              <span style={{ color: changed ? "var(--color-text-secondary)" : "var(--color-text-primary)" }}>
                {row.actual.player_id ? `${row.actual.name} ${formatPoints(row.actual.points)}` : "Empty"}
              </span>
              <span className="font-bold" style={{ color: changed ? "var(--color-success)" : "var(--color-text-primary)" }}>
                {row.optimal.player_id ? `${row.optimal.name} ${formatPoints(row.optimal.points)}` : "Empty"}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SeasonSection({ season }: { season: NonNullable<RoundupResponse["season"]> }) {
  const worst = Math.max(0, ...season.weeks.map((w) => w.left_on_bench));
  const hero = roundupHero(season);
  return (
    <section className="flex flex-col gap-2" aria-label="Season bench regret">
      <CardHeading kicker="Season to date" title="Bench regret" />
      <AccentCard accent="var(--color-diagnostic)" as="div">
        {hero ? (
          <div className="flex flex-col gap-1" data-testid="season-hero">
            <span className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
              <span className="text-display font-extrabold tabular-nums" style={{ color: "var(--color-text-primary)" }} data-testid="season-hero-share">
                {hero.share}
              </span>
              <Delta value={hero.avgLostPerWeek} decimals={1} suffix=" / wk" label="left on the bench" testId="season-hero-delta" className="text-sm" />
            </span>
            <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              of your lost points were foreseeable
            </span>
            <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>
              {hero.caption}
            </span>
          </div>
        ) : null}
        <p className={hero ? "text-xs" : "text-sm"} style={{ color: hero ? "var(--color-text-muted)" : "var(--color-text-primary)" }} data-testid="season-summary">
          {season.summary}
        </p>
        <div className="flex flex-col gap-1">
          {season.weeks.map((w) => (
            <div key={w.week} className="grid grid-cols-[2.5rem_1fr_3rem] items-center gap-2 text-xs">
              <span style={{ color: "var(--color-text-muted)" }}>Wk {w.week}</span>
              <span className="h-2 rounded-full" style={{ background: "var(--color-surface-muted)" }}>
                <span
                  className="block h-2 rounded-full"
                  style={{ width: `${regretBarPercent(w.left_on_bench, worst)}%`, background: "var(--color-diagnostic)" }}
                />
              </span>
              <span className="text-right font-bold" style={{ color: "var(--color-text-primary)" }}>
                {formatPoints(w.left_on_bench)}
              </span>
            </div>
          ))}
        </div>
      </AccentCard>
    </section>
  );
}
