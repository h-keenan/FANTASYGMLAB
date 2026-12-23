"use client";

import { useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/EmptyState";
import { MotionIn } from "@/components/Motion";
import { PillRow } from "@/components/PillRow";
import { SimFace, SimFeedSheet } from "@/components/SimHomeParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { Icon } from "@/components/ui/Icon";
import { SimPlayerChip, SimSeeAll, SimTeamLink, simToneColor, type SimCtx } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { api } from "@/lib/api";
import type { SimGamePlayer, SimHomeInjury, SimLeagueResponse, SimTransactionPlayer } from "@/lib/simGame";
import { SIM_FEED_FILTERS, simFeedFilter, simFeedItems, simFeedOpenLabel, simFeedTarget, type SimFeedFilter, type SimFeedItem } from "@/lib/simHomeView";
import { simPreview } from "@/lib/simLayout";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

function asFace(p: SimTransactionPlayer) {
  return { id: p.id, headshot_id: p.headshot_id, name: p.name, pos: p.pos, team: p.team ?? null };
}

/** The week's biggest upset as a hero: both crests, the score, and how far down the standings the winner was. */
function UpsetHero({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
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
      <button type="button" className="flex w-full items-center gap-2 text-left" style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }} aria-haspopup="dialog" aria-label={`${w} beat ${l}. Open the upset`} onClick={() => onOpen(item)} data-testid="sim-feed-upset-open">
        <span className="min-w-0 flex-1 text-center text-sm" style={{ color: "var(--color-text-secondary)" }}>{`${w} (#${s.winnerRank} in the standings) beat ${l} (#${s.loserRank}).`}</span>
        <span className="shrink-0" aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
      </button>
    </section>
  );
}

function FeedCard({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
  const first = item.teamIds[0];
  const teamName = first ? (names[first] ?? item.lead) : item.lead;
  const title = item.kind === "upset" ? item.text : item.kind === "injury" || item.kind === "streak" ? item.lead : teamName || item.label;
  const body = item.kind === "upset" || item.kind === "trade" || item.kind === "waiver" || item.kind === "move" ? item.text : item.kind === "streak" ? item.text : item.text;
  return (
    <article className="glass-surface flex flex-col gap-2 p-4" data-testid="sim-feed-card" data-kind={item.kind}>
      <button type="button" className="flex w-full flex-col gap-2 text-left" style={{ minHeight: "var(--touch-target-min)", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }} aria-haspopup="dialog" aria-label={simFeedOpenLabel(item)} onClick={() => onOpen(item)} data-testid="sim-feed-card-open">
        <span className="flex w-full items-start gap-3">
          {item.kind === "injury" && item.players[0] ? <SimFace player={asFace(item.players[0])} size={44} /> : first ? <SimTeamLogo name={teamName || "Team"} size="card" /> : null}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="break-words text-title-sm font-extrabold leading-tight">{title}</span>
            {item.week != null ? <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{`Week ${item.week}`}</span> : null}
          </span>
          <ToneBadge label={item.label} color={simToneColor(item.tone)} size="sm" />
          <span className="shrink-0 self-center" aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
        </span>
        {item.kind === "trade" || item.kind === "waiver" || item.kind === "move" || item.kind === "injury" || item.kind === "streak" ? <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{body}</span> : null}
      </button>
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
  const [story, setStory] = useState<SimFeedItem | null>(null);
  const openStory = (item: SimFeedItem) => {
    const t = simFeedTarget(item);
    if (t.kind === "player") ctx.openPlayer(t.player as unknown as SimGamePlayer);
    else if (t.kind === "team") ctx.openTeam(t.teamId);
    else setStory(item);
  };
  const showHero = Boolean(featured) && (filter === "all" || filter === "upset");
  return (
    <section className="flex flex-col gap-3" aria-label="League feed" data-testid="sim-league-feed">
      <PillRow ariaLabel="Feed filter" variant="scroll" options={SIM_FEED_FILTERS.map((f) => ({ label: f.label, value: f.value }))} active={filter} onSelect={(v) => setFilter(v as SimFeedFilter)} />
      {showHero && featured ? <UpsetHero item={featured} names={names} onOpen={openStory} /> : null}
      {items.length === 0 ? (
        <EmptyState title="Quiet so far" subtitle="Trades, waiver moves, upsets and streaks show up here once the season gets going." />
      ) : shown.length === 0 && !showHero ? (
        <EmptyState title="Nothing here yet" subtitle="No stories of this kind so far this season." />
      ) : (
        page.shown.map((item, i) => (
          <MotionIn key={item.id} index={i} count={page.shown.length}>
            <FeedCard item={item} names={names} onOpen={openStory} />
          </MotionIn>
        ))
      )}
      <SimSeeAll hidden={page.hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      {story ? <SimFeedSheet item={story} names={names} onOpenPlayer={ctx.openPlayer} onClose={() => setStory(null)} /> : null}
    </section>
  );
}
