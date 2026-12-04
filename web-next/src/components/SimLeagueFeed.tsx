"use client";

import { useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/EmptyState";
import { MotionIn } from "@/components/Motion";
import { PillRow } from "@/components/PillRow";
import { SimFace } from "@/components/SimHomeParts";
import { SimPlayerChip, SimSeeAll, SimTeamLink, simToneColor, type SimCtx } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { api } from "@/lib/api";
import type { SimGamePlayer, SimHomeInjury, SimLeagueResponse, SimTransactionPlayer } from "@/lib/simGame";
import { SIM_FEED_FILTERS, simFeedFilter, simFeedItems, type SimFeedFilter, type SimFeedItem } from "@/lib/simHomeView";
import { simPreview } from "@/lib/simLayout";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

function asFace(p: SimTransactionPlayer) {
  return { id: p.id, headshot_id: p.headshot_id, name: p.name, pos: p.pos, team: p.team ?? null };
}

/** The week's biggest upset as a hero: both crests, the score, and how far down the standings the winner was. */
function UpsetHero({ item, names }: { item: SimFeedItem; names: Record<string, string> }) {
  const s = item.score;
  if (!s) return null;
  const w = names[s.winnerId] ?? "Winner";
  const l = names[s.loserId] ?? "Loser";
  return (
    <section className="glass-surface flex flex-col gap-3 p-4" style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--color-premium) 40%, transparent)" }} aria-label="Upset of the week" data-testid="sim-feed-upset">
      <div className="flex items-center justify-between gap-2">
        <span className="text-label font-extrabold uppercase" style={{ ...EYEBROW, color: "var(--color-premium)" }}>Upset of the week</span>
        {item.week != null ? <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Week ${item.week}`}</span> : null}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
        <div className="flex min-w-0 flex-col items-center gap-1 text-center">
          <SimTeamLink teamId={s.winnerId} name={w} size="hero" stacked />
          <span className="text-display font-extrabold tabular-nums" style={{ color: "var(--color-success)" }}>{s.winnerPts.toFixed(1)}</span>
        </div>
        <ToneBadge label={`#${s.winnerRank} beat #${s.loserRank}`} color="var(--color-premium)" size="sm" />
        <div className="flex min-w-0 flex-col items-center gap-1 text-center">
          <SimTeamLink teamId={s.loserId} name={l} size="hero" stacked />
          <span className="text-display font-extrabold tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{s.loserPts.toFixed(1)}</span>
        </div>
      </div>
      <p className="text-center text-sm" style={{ color: "var(--color-text-secondary)" }}>{`${w} (#${s.winnerRank} in the standings) beat ${l} (#${s.loserRank}).`}</p>
    </section>
  );
}

function FeedCard({ item, names, onOpenPlayer }: { item: SimFeedItem; names: Record<string, string>; onOpenPlayer: (p: SimGamePlayer) => void }) {
  const first = item.teamIds[0];
  const teamName = first ? (names[first] ?? item.lead) : item.lead;
  const title = item.kind === "upset" ? item.text : item.kind === "injury" || item.kind === "streak" ? item.lead : teamName || item.label;
  const body = item.kind === "upset" || item.kind === "trade" || item.kind === "waiver" || item.kind === "move" ? item.text : item.kind === "streak" ? item.text : item.text;
  return (
    <article className="glass-surface flex flex-col gap-2 p-4" data-testid="sim-feed-card" data-kind={item.kind}>
      <div className="flex items-start gap-3">
        {item.kind === "injury" && item.players[0] ? <SimFace player={asFace(item.players[0])} size={44} onOpen={onOpenPlayer} /> : first ? <SimTeamLink teamId={first} name={teamName} size="card" hideName /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="break-words text-title-sm font-extrabold leading-tight">{title}</span>
          {item.week != null ? <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Week ${item.week}`}</span> : null}
        </div>
        <ToneBadge label={item.label} color={simToneColor(item.tone)} size="sm" />
      </div>
      {item.kind === "trade" || item.kind === "waiver" || item.kind === "move" || item.kind === "injury" || item.kind === "streak" ? <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{body}</p> : null}
      {item.kind !== "injury" && item.players.length > 0 ? (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Players in this move">
          {item.players.map((p) => (
            <li key={`${p.role}-${p.id}`} className="flex items-center gap-2">
              <span className="w-10 shrink-0"><ToneBadge label={p.role} color={simToneColor(p.role === "get" || p.role === "add" ? "success" : "muted")} size="xs" /></span>
              <SimPlayerChip player={p} size={32} />
            </li>
          ))}
        </ul>
      ) : null}
      {item.run ? (
        <ul className="flex gap-1.5" aria-label="Recent results">
          {item.run.map((r, i) => <li key={i}><ToneBadge label={r} color="var(--color-success)" size="sm" /></li>)}
        </ul>
      ) : null}
    </article>
  );
}

/** The League tab's Feed: filters, the upset of the week, then every story (trades, waivers, upsets, your injuries, streaks) as a card with faces and crests. */
export function SimLeagueFeed({ ctx, league, names }: { ctx: SimCtx; league: SimLeagueResponse; names: Record<string, string> }) {
  const [filter, setFilter] = useState<SimFeedFilter>("all");
  const [all, setAll] = useState(false);
  const [injuries, setInjuries] = useState<SimHomeInjury[]>([]);
  const { gameId } = ctx;
  // Your injuries come from Home (the same cached read); best effort, the rest of the feed does not wait for it.
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(api.getSimHome(gameId))
      .then((body) => {
        if (!cancelled && body && !body.reason) setInjuries(body.injuries ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick]);
  const items = useMemo(() => simFeedItems({ league, names, youId: ctx.game.you?.team_id, injuries, week: ctx.game.week }), [league, names, ctx.game.you?.team_id, ctx.game.week, injuries]);
  const featured = items.find((i) => i.kind === "upset");
  const shown = simFeedFilter(items, filter).filter((i) => !(filter === "all" && i === featured));
  const page = simPreview(shown, all, 8);
  const showHero = Boolean(featured) && (filter === "all" || filter === "upset");
  return (
    <section className="flex flex-col gap-3" aria-label="League feed" data-testid="sim-league-feed">
      <PillRow ariaLabel="Feed filter" variant="scroll" options={SIM_FEED_FILTERS.map((f) => ({ label: f.label, value: f.value }))} active={filter} onSelect={(v) => setFilter(v as SimFeedFilter)} />
      {showHero && featured ? <UpsetHero item={featured} names={names} /> : null}
      {items.length === 0 ? (
        <EmptyState title="Quiet so far" subtitle="Trades, waiver moves, upsets and streaks show up here once the season gets going." />
      ) : shown.length === 0 && !showHero ? (
        <EmptyState title="Nothing here yet" subtitle="No stories of this kind so far this season." />
      ) : (
        page.shown.map((item, i) => (
          <MotionIn key={item.id} index={i} count={page.shown.length}>
            <FeedCard item={item} names={names} onOpenPlayer={ctx.openPlayer} />
          </MotionIn>
        ))
      )}
      <SimSeeAll hidden={page.hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
    </section>
  );
}
