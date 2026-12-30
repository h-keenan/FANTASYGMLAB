"use client";

import { useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/EmptyState";
import { PillRow } from "@/components/PillRow";
import { ListRow, Surface } from "@/components/ui/kit";
import { SimFeedList, SimFeedSheet } from "@/components/SimHomeParts";
import { SimSeeAll, SimTeamLink, type SimCtx } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { simFetchOnce } from "@/lib/simFetchOnce";
import { api } from "@/lib/api";
import type { SimGamePlayer, SimHomeInjury, SimLeagueResponse } from "@/lib/simGame";
import { SIM_FEED_FILTERS, simFeedFilter, simFeedItems, simFeedTarget, type SimFeedFilter, type SimFeedItem } from "@/lib/simHomeView";
import { simPreview } from "@/lib/simLayout";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

/** The week's biggest upset as a hero: both crests, the score, and how far down the standings the winner was. */
function UpsetHero({ item, names, onOpen }: { item: SimFeedItem; names: Record<string, string>; onOpen: (item: SimFeedItem) => void }) {
  const s = item.score;
  if (!s) return null;
  const w = names[s.winnerId] ?? "Winner";
  const l = names[s.loserId] ?? "Loser";
  return (
    <section className="glass-surface flex flex-col gap-3 p-4" style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--color-premium) 40%, transparent)" }} aria-label="Upset of the week" data-testid="sim-feed-upset">
      <div className="flex items-center justify-between gap-2">
        <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "var(--color-premium)" }}>Upset of the week</span>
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
      <ListRow
        title={`${w} (#${s.winnerRank} in the standings) beat ${l} (#${s.loserRank}).`}
        onPress={() => onOpen(item)}
        ariaLabel={`${w} beat ${l}. Open the upset`}
        divider={false}
        testId="sim-feed-upset-open"
      />
    </section>
  );
}

/** The League tab's Feed: filters, the upset of the week, then every story (trades, waivers, upsets, your injuries, streaks) as one kit row; a row opens its story, player or team. */
export function SimLeagueFeed({ ctx, league, names }: { ctx: SimCtx; league: SimLeagueResponse; names: Record<string, string> }) {
  const [filter, setFilter] = useState<SimFeedFilter>("all");
  const [all, setAll] = useState(false);
  const [injuries, setInjuries] = useState<SimHomeInjury[]>([]);
  const { gameId } = ctx;
  // Your injuries come from Home (the same cached read); best effort, the rest of the feed does not wait for it.
  useEffect(() => {
    let cancelled = false;
    simFetchOnce(`home:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimHome(gameId)))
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
        <Surface padding="none">
          <SimFeedList items={page.shown} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} showWeek label="League stories" />
        </Surface>
      )}
      <SimSeeAll hidden={page.hidden} expanded={all} onToggle={() => setAll((v) => !v)} />
      {story ? <SimFeedSheet item={story} names={names} onOpenPlayer={ctx.openPlayer} onClose={() => setStory(null)} /> : null}
    </section>
  );
}
