"use client";

import Link from "next/link";
import { useEffect, useId, useState, type MouseEvent } from "react";

import { ratingChartPoints } from "@/components/RatingHistoryChart";
import { SkeletonText } from "@/components/Skeleton";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { Delta } from "@/components/ui/Delta";
import { ExpandChevron, ExpandPanel } from "@/components/ui/ExpandHeader";
import { Collapse } from "@/components/ui/Presence";
import { TierGems } from "@/components/ui/TierGems";
import { TrendChart } from "@/components/ui/TrendChart";
import { ageCurveDetail, metaLine, type BoardRow, type BoardTier } from "@/lib/seo/rankingsBoard";
import { trendLabel } from "@/lib/seo/content";
import type { PublicRatingHistory } from "@/lib/seo/publicValues";
import { PLAYER_PATH } from "@/lib/seo/site";
import { Icon } from "@/components/ui/Icon";

/** The first rows are above or near the fold on every phone: their photos load now so no circle sits empty. */
const EAGER_ROWS = 12;

const fmt = (n: number) => n.toLocaleString("en-US");
const historyCache = new Map<string, PublicRatingHistory | null>();

/** The 90-day sparkline, fetched only once the row is opened (never per row on load). Only a good answer is remembered. */
function RowSparkline({ playerId, name }: { playerId: string; name: string }) {
  const [history, setHistory] = useState<PublicRatingHistory | null | undefined>(() => historyCache.get(playerId));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (historyCache.has(playerId)) return;
    let cancelled = false;
    fetch(`/api/public-rating-history/${encodeURIComponent(playerId)}`)
      .then((r) => (r.ok ? (r.json() as Promise<PublicRatingHistory>) : Promise.reject(new Error("history unavailable"))))
      .then((h) => {
        historyCache.set(playerId, h);
        if (!cancelled) setHistory(h);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [playerId, attempt]);
  const points = history?.points ?? [];
  return (
    <div className="col-span-2 flex flex-col gap-1" data-testid="row-sparkline">
      <span className="text-xs font-semibold" style={{ color: "var(--color-text-muted)" }}>
        90-day rating
      </span>
      {history === undefined && failed ? (
        <span className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
          Couldn&apos;t load his history.
          <button
            type="button"
            className="text-xs font-bold"
            style={{ color: "var(--color-accent)" }}
            onClick={(e) => {
              e.stopPropagation();
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </span>
      ) : history === undefined ? (
        <SkeletonText lines={1} label="Loading 90-day history" />
      ) : points.length >= 2 ? (
        <TrendChart points={ratingChartPoints(points)} name={`${name} rating`} unit="rating" xNoun="day" variant="compact" height={44} clamp={[0, 99]} yPad={2} testId="rank-sparkline" />
      ) : (
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>History is not available for him yet.</span>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{label}</span>
      <span className="text-sm font-bold">{children}</span>
    </div>
  );
}

function BoardRowItem({ row, top, tierColor, otherLabel, positionUpper }: { row: BoardRow; top: number; tierColor: string; otherLabel: string; positionUpper: string }) {
  const { player, slug, other, weekDelta, rank } = row;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const pct = Math.max(2, Math.min(100, Math.round((player.score / top) * 100)));
  const trend = trendLabel(player.trend);
  const ageCurve = ageCurveDetail(player);
  const toggle = () => setOpen((v) => !v);
  const nameStyle = { color: "var(--color-text-primary)" };
  const onName = (e: MouseEvent) => {
    // A plain tap expands the row; modified clicks (new tab) and the "Open" link still navigate to the player page.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
  };
  return (
    <li style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="rankings-row" data-open={open ? "true" : "false"}>
      <div className="flex cursor-pointer items-center gap-3 px-3 py-2.5" onClick={toggle} style={{ minHeight: "var(--touch-target-min, 44px)" }}>
        <span className="w-6 shrink-0 text-center text-sm font-extrabold tabular-nums" style={{ color: "var(--color-text-muted)" }}>{rank}</span>
        <PlayerAvatarSlot player={{ id: player.player_id, name: player.name, position: player.position, team: player.team, age: player.age, tier: player.tier }} tier="row" nonInteractive="the whole row expands in place" eager={rank <= EAGER_ROWS} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {slug ? (
            <Link href={PLAYER_PATH(slug)} onClick={onName} aria-expanded={open} aria-controls={bodyId} className="min-w-0 break-words text-base font-extrabold leading-tight" style={nameStyle}>
              {player.name}
            </Link>
          ) : (
            <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={(e) => { e.stopPropagation(); toggle(); }} className="min-w-0 break-words text-left text-base font-extrabold leading-tight" style={nameStyle}>
              {player.name}
            </button>
          )}
          <span className="truncate text-xs" style={{ color: "var(--color-text-muted)" }}>{metaLine(player)}</span>
          <div className="mt-0.5 h-1.5 overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,0.1)" }} role="img" aria-label={`${pct}% of the #1 value`}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: tierColor }} data-testid="rank-bar" />
          </div>
        </div>
        <div className="flex w-[4.5rem] shrink-0 flex-col items-end gap-0.5">
          <span className="text-base font-extrabold tabular-nums">{fmt(player.score)}</span>
          {weekDelta === null ? null : weekDelta === 0 ? (
            <span className="text-xs font-semibold" style={{ color: "var(--color-delta-flat)" }}>Steady</span>
          ) : (
            <span className="text-xs"><Delta value={weekDelta} /></span>
          )}
          <ExpandChevron open={open} />
        </div>
      </div>
      <Collapse open={open} id={bodyId} className="px-2 pb-2.5">
        <ExpandPanel tone="accent">
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {other ? <Fact label={`${otherLabel} rank`}>{`${positionUpper}${other.rank} · ${fmt(other.value)}`}</Fact> : null}
            {ageCurve ? <Fact label="Age curve">{ageCurve}</Fact> : null}
            {trend ? <Fact label="Workload"><span className="capitalize">{trend}</span></Fact> : null}
            <RowSparkline playerId={player.player_id} name={player.name} />
          </div>
          {slug ? (
            <Link href={PLAYER_PATH(slug)} className="self-end text-sm font-extrabold" style={{ color: "var(--color-accent)" }} data-testid="row-open">
              Open <Icon name="chevron-right" size="sm" />
            </Link>
          ) : null}
        </ExpandPanel>
      </Collapse>
    </li>
  );
}

/** One glass card per tier: coloured left edge, tier name, value range, then its rows. */
export function RankingsBoard({ tiers, otherLabel, positionUpper }: { tiers: readonly BoardTier[]; otherLabel: string; positionUpper: string }) {
  const top = Math.max(1, ...tiers.map((t) => t.max));
  return (
    <div className="flex flex-col gap-4" data-testid="rankings-board">
      {tiers.map((tier) => {
        const color = `var(${tier.colorVar})`;
        return (
          <section key={`${tier.number}-${tier.tierId}`} className="glass-surface overflow-hidden" style={{ borderLeft: `4px solid ${color}` }} aria-label={`Tier ${tier.number}, ${tier.label}`} data-testid="rankings-tier">
            <header className="flex items-center justify-between gap-2 px-3 py-2.5">
              <h2 className="flex min-w-0 items-center gap-2 text-xs font-extrabold " style={{ color, letterSpacing: "0.08em" }}>
                <span className="truncate">Tier {tier.number} · {tier.label}</span>
                <TierGems tier={tier.label} />
              </h2>
              <span className="shrink-0 text-xs font-semibold tabular-nums" style={{ color: "var(--color-text-muted)" }}>
                {tier.min === tier.max ? fmt(tier.max) : `${fmt(tier.min)} – ${fmt(tier.max)}`}
              </span>
            </header>
            <ol className="m-0 list-none p-0">
              {tier.rows.map((row) => (
                <BoardRowItem key={row.player.player_id} row={row} top={top} tierColor={color} otherLabel={otherLabel} positionUpper={positionUpper} />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
