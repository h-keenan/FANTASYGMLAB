"use client";

import { useMemo, useState } from "react";
import { AccentCard } from "@/components/AccentCard";
import { Button, ButtonLink } from "@/components/Button";
import { PlayerIdentity } from "@/components/PlayerRow";
import { SectionHeading } from "@/components/SectionHeading";
import { ToneBadge } from "@/components/ToneBadge";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import { injuryGapNote, waiverBoardChips } from "@/lib/computedSurface";
import { ViewTabs } from "@/components/ui/ViewTabs";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { waiverInjuryDisplay } from "@/lib/waiversPresentation";
import type { WaiverPlayer } from "@/lib/api";
import {
  BOARD_CATEGORY_BLURB,
  BOARD_CHIP_LABEL,
  BOARD_PREVIEW_ITEMS,
  EXPLORE_SORT_LABEL,
  addDropLine,
  alsoLine,
  dropCostLine,
  boardColumns,
  boardHero,
  evidenceRows,
  exploreRows,
  formatDelta,
  signalsConfidence,
  signalsLine,
  sortExplore,
  usageArrow,
  type BoardCategory,
  type ExploreSort,
  type WaiverBoard,
  type WaiverBoardItem,
} from "@/lib/waiverBoard";

/**
 * The Waiver Board (modules/waiver_board.py): the always-useful half of Waivers. A hero line with what was checked, one
 * "Best move today" card with its evidence rows, why it won and "N of 4 signals agree", compact category cards (top 2 + see more),
 * and a "Not shown today" box with the honest reason for each empty category. Presentation only: every sentence comes
 * from lib/waiverBoard.ts, which the app shares. Basic usage (snaps, volume) is free for everyone.
 */

const CATEGORY_ACCENT: Record<BoardCategory, string> = {
  upgrades: "var(--color-accent)",
  stashes: "var(--color-success)",
  block: "var(--color-warning)",
  streamers: "var(--color-accent)",
  next_year: "var(--color-success)",
  dynasty_upside: "var(--color-success)",
  swap: "var(--color-text-muted)",
};

function money(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="flex flex-col min-w-0 px-2 py-1" style={{ background: "var(--color-surface-muted)", borderRadius: "var(--radius-sm, 6px)" }}>
      <span className="text-caption uppercase font-bold" style={{ color: "var(--color-text-muted)" }}>{label}</span>
      <span className="text-sm font-extrabold tabular-nums" style={{ color: tone ?? "var(--color-text-primary)" }}>{value}</span>
      {sub ? <span className="text-caption truncate" style={{ color: "var(--color-text-muted)" }}>{sub}</span> : null}
    </div>
  );
}

function ItemIdentity({ item }: { item: WaiverBoardItem }) {
  const injury = waiverInjuryDisplay(item.injury_status);
  return (
    <PlayerIdentity
      identity={{ ...(item as WaiverPlayer), sourceLabel: "Waivers" }}
      playerId={item.player_id}
      name={item.name || "Unknown player"}
      position={item.position}
      tier={item.tier}
      injuryStatus={injury.label}
      avatarSize={40}
    >
      {[item.team || "FA", item.age != null ? String(item.age) : null, item.evidence.position_rank != null ? `${item.position}${item.evidence.position_rank}` : null].filter(Boolean).join(" · ")}
    </PlayerIdentity>
  );
}

function ItemStats({ item }: { item: WaiverBoardItem }) {
  const u = item.evidence.usage;
  return (
    <div className="grid grid-cols-3 gap-1.5" data-testid="board-item-stats">
      <Stat
        label="Usage"
        value={usageArrow(u)}
        sub={u?.snap_delta != null ? `snaps ${u.snap_delta > 0 ? "+" : ""}${u.snap_delta}` : u?.target_share_pct != null ? `${u.target_share_pct}% tgt share` : undefined}
        tone={u?.direction === "up" ? "var(--color-success)" : undefined}
      />
      <Stat label="PPG" value={item.evidence.ppg != null ? item.evidence.ppg.toFixed(1) : "—"} sub="season" />
      <Stat
        label="Sched"
        value={item.evidence.opponent_defense_tier ? item.evidence.opponent_defense_tier[0].toUpperCase() + item.evidence.opponent_defense_tier.slice(1) : "—"}
        sub={item.evidence.opponent ? `vs ${item.evidence.opponent}` : undefined}
        tone={item.evidence.opponent_defense_tier === "weak" ? "var(--color-success)" : undefined}
      />
    </div>
  );
}

function PairLine({ item }: { item: WaiverBoardItem }) {
  const { add, drop } = item.add_drop;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0" data-testid="board-add-drop" aria-label={addDropLine(item)}>
      <span className="font-bold" style={{ color: "var(--color-success)" }}>Add</span>
      <span className="font-semibold min-w-0">{add.name}</span>
      {drop ? (
        <>
          <span className="font-bold" style={{ color: "var(--color-warning)" }}>Drop</span>
          <span className="font-semibold min-w-0">{drop.name}</span>
        </>
      ) : (
        <span style={{ color: "var(--color-text-muted)" }}>{item.add_drop.open_spot ? "open roster spot, no cut" : "No good drop: hold your spot"}</span>
      )}
    </div>
  );
}

/** What the cut costs: position rank, ppg, value, and the delta against the add. */
function DropCost({ item }: { item: WaiverBoardItem }) {
  const line = dropCostLine(item);
  if (!line) return null;
  return (
    <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="board-drop-cost">{line}</p>
  );
}

function ReviewButton({ item }: { item: WaiverBoardItem }) {
  const { openPlayer } = usePlayerQuickView();
  return (
    <Button variant="accentOutline" size="sm" onClick={() => openPlayer({ ...(item as WaiverPlayer), sourceLabel: "Waivers" })}>
      Review
    </Button>
  );
}

/** Trending adds, the matchup and the injury gap as compact chips; the gap chip opens its note on tap. */
function BoardDataChips({ item }: { item: WaiverBoardItem }) {
  const [open, setOpen] = useState(false);
  const chips = waiverBoardChips(item);
  const note = injuryGapNote(item);
  if (chips.length === 0) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="board-data-chips">
        {chips.map((chip) =>
          chip.key === "injury_gap" && note ? (
            <button key={chip.key} type="button" className="tap-link" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ background: "none", border: 0, padding: 0 }}>
              <SurfaceChipPill chip={{ ...chip, label: `${chip.label} ${open ? "\u25B4" : "\u25BE"}` }} testId="board-injury-chip" />
            </button>
          ) : (
            <SurfaceChipPill key={chip.key} chip={chip} testId={`board-chip-${chip.key}`} />
          ),
        )}
      </div>
      {open && note ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="board-injury-note">{note}</p>
      ) : null}
    </>
  );
}

function BoardItemCard({ item }: { item: WaiverBoardItem }) {
  const also = alsoLine(item);
  return (
    <div className="flex flex-col gap-2 py-3" data-testid="board-item" data-category={item.category}>
      <div className="flex items-start justify-between gap-2">
        <ItemIdentity item={item} />
        <div className="flex flex-col items-end shrink-0">
          <span className="text-caption uppercase font-bold" style={{ color: "var(--color-text-muted)" }}>Value</span>
          <span className="text-base font-extrabold tabular-nums">{money(item.value)}</span>
          {item.value_delta != null ? (
            <span className="text-caption font-bold tabular-nums" style={{ color: item.value_delta >= 0 ? "var(--color-success)" : "var(--color-warning)" }}>
              {formatDelta(Math.round(item.value_delta))}
            </span>
          ) : null}
        </div>
      </div>
      <ItemStats item={item} />
      <BoardDataChips item={item} />
      <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{item.why}</p>
      <div className="flex flex-wrap gap-1.5">
        {item.week_only ? <ToneBadge label="This week only" color="var(--color-warning)" /> : null}
        {item.stash_for ? <ToneBadge label={`Covers ${item.stash_for.name}`} color="var(--color-success)" /> : null}
        {item.block_for?.meet_note ? <ToneBadge label={`${item.block_for.team_name ?? "Opponent"}: ${item.block_for.meet_note}`} color="var(--color-warning)" wrap /> : null}
        {item.next_year_gain ? <ToneBadge label={`+${money(item.next_year_gain)} value next year`} color="var(--color-success)" /> : null}
        {item.fills_future_gap ? <ToneBadge label="Fills a future gap" color="var(--color-accent)" /> : null}
        {item.evidence.cost.text ? <ToneBadge label={item.evidence.cost.text} color="var(--color-text-secondary)" wrap /> : null}
        {also ? <ToneBadge label={also} color="var(--color-text-muted)" wrap /> : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <PairLine item={item} />
        <ReviewButton item={item} />
      </div>
      <DropCost item={item} />
    </div>
  );
}

function BestMoveCard({ item, addNowHref }: { item: WaiverBoardItem; addNowHref: string | null }) {
  const rows = evidenceRows(item);
  return (
    <AccentCard accent="var(--color-accent)" as="article" data-testid="best-move">
      <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "var(--letter-spacing-badge)" }}>
        Best move today · {BOARD_CHIP_LABEL[item.category]}
      </span>
      {item.best_move_reason ? (
        <p className="m-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }} data-testid="best-move-reason">{item.best_move_reason}</p>
      ) : null}
      <ItemIdentity item={item} />
      <div className="flex flex-col" style={{ border: "var(--border-width-default) solid var(--color-border)" }}>
        {rows.map((r, i) => (
          <div
            key={r.signal}
            className="flex items-baseline justify-between gap-3 px-2 py-1"
            style={i > 0 ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}
            data-testid={`evidence-${r.signal}`}
          >
            <span className="text-caption uppercase font-bold shrink-0" style={{ color: "var(--color-text-muted)" }}>{r.label}</span>
            <span
              className="text-xs text-right min-w-0"
              style={{ color: r.tone === "good" ? "var(--color-success)" : "var(--color-text-secondary)" }}
            >
              {r.text}
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2" data-testid="signals-agree">
        <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>{signalsLine(item)}</span>
        <ToneBadge label={signalsConfidence(item)} color="var(--color-accent)" />
      </div>
      <PairLine item={item} />
      <DropCost item={item} />
      <div className="flex gap-2">
        <ReviewButton item={item} />
        {addNowHref && item.acquisition === "free_agent_now" ? (
          <ButtonLink href={addNowHref} target="_blank" rel="noopener noreferrer" size="sm" variant="primary">Add in Sleeper ↗</ButtonLink>
        ) : null}
      </div>
    </AccentCard>
  );
}

function CategoryCard({ category, label, count, items, emptyReason }: { category: BoardCategory; label: string; count: number; items: WaiverBoardItem[]; emptyReason: string }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, BOARD_PREVIEW_ITEMS);
  if (items.length === 0) return null;
  return (
    <AccentCard accent={CATEGORY_ACCENT[category]} as="section" compact data-testid={`board-card-${category}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="m-0 text-base font-extrabold">{label}</h3>
        <span className="text-xs font-bold tabular-nums" style={{ color: "var(--color-text-muted)" }}>{count}</span>
      </div>
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{BOARD_CATEGORY_BLURB[category]}</p>
      <div className="flex flex-col divide-y" style={{ borderColor: "var(--color-border)" }}>
        {shown.map((item) => (
          <BoardItemCard key={item.player_id} item={item} />
        ))}
      </div>
      {items.length > BOARD_PREVIEW_ITEMS ? (
        <button type="button" className="tap-link text-sm font-bold self-start" style={{ color: "var(--color-accent)" }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Show less" : `See ${items.length - BOARD_PREVIEW_ITEMS} more`}
        </button>
      ) : null}
      <span className="sr-only">{emptyReason}</span>
    </AccentCard>
  );
}

export function WaiverBoardSection({ board, addNowHref }: { board: WaiverBoard; addNowHref: string | null }) {
  const hero = boardHero(board);
  const columns = boardColumns(board);
  const visible = columns.filter((c) => c.items.length > 0);
  return (
    <div className="flex flex-col gap-3" data-testid="waiver-board">
      <section className="glass-surface flex flex-col gap-2 p-4" aria-labelledby="board-hero-heading">
        <h2 id="board-hero-heading" className="m-0 text-xl font-extrabold">{hero.headline}</h2>
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{hero.sub}</p>
        <div className="flex flex-wrap gap-1.5" data-testid="board-hero-chips">
          {hero.chips.map((chip) => (
            <ToneBadge key={chip} label={chip} color="var(--color-accent)" />
          ))}
        </div>
      </section>
      {board.best_move ? <BestMoveCard item={board.best_move} addNowHref={addNowHref} /> : null}
      {visible.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-2 items-start">
          {visible.map((c) => (
            <CategoryCard key={c.key} category={c.key} label={c.label} count={c.count} items={c.items} emptyReason={c.empty_reason} />
          ))}
        </div>
      ) : null}
      {board.not_shown.length > 0 ? (
        <section className="glass-surface flex flex-col gap-2 p-3" aria-labelledby="not-shown-heading" data-testid="board-not-shown">
          <h3 id="not-shown-heading" className="m-0 text-sm font-extrabold">Not shown today</h3>
          {board.not_shown.map((n) => (
            <p key={n.category} className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
              <span className="font-bold" style={{ color: "var(--color-text-primary)" }}>{BOARD_CHIP_LABEL[n.category]}. </span>
              {n.reason}
            </p>
          ))}
        </section>
      ) : null}
    </div>
  );
}

const SORT_OPTIONS = (Object.keys(EXPLORE_SORT_LABEL) as ExploreSort[]).map((value) => ({ value, label: EXPLORE_SORT_LABEL[value] }));

/** "Explore all": every free agent in one sortable table (swipe sideways on a phone). Delta = value over your cut. */
export function WaiverExploreTable({ players, board, limit = 60 }: { players: ReadonlyArray<WaiverPlayer>; board: WaiverBoard | null | undefined; limit?: number }) {
  const [sort, setSort] = useState<ExploreSort>("delta");
  const rows = useMemo(() => sortExplore(exploreRows(players, board), sort, true).slice(0, limit), [players, board, sort, limit]);
  const th = "text-caption uppercase font-bold text-right px-2 py-1 whitespace-nowrap";
  return (
    <section className="flex flex-col gap-2" aria-labelledby="explore-all-heading" data-testid="waiver-explore-table">
      <SectionHeading><span id="explore-all-heading">Explore all {players.length}</span></SectionHeading>
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
        Value gained is measured against your cheapest cut{board?.cut?.name ? ` (${board.cut.name})` : ""}. Roster % is not tracked, so it is not shown.
      </p>
      <ViewTabs label="Sort by" value={sort} options={SORT_OPTIONS} onChange={setSort} />
      <div className="glass-surface overflow-x-auto">
        <table className="w-full text-sm" style={{ borderCollapse: "collapse", minWidth: "34rem" }}>
          <thead>
            <tr style={{ color: "var(--color-text-muted)" }}>
              <th className="text-caption uppercase font-bold text-left px-2 py-1">Player</th>
              <th className={th}>Usage</th>
              <th className={th}>PPG</th>
              <th className={th}>Rank</th>
              <th className={th}>Sched</th>
              <th className={th}>Value</th>
              <th className={th}>Gain</th>
              <th className={th}>Fits</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.player.player_id} style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="explore-row">
                <td className="px-2 py-1.5 min-w-[10rem]">
                  <PlayerIdentity
                    identity={{ ...r.player, sourceLabel: "Waivers" }}
                    playerId={r.player.player_id}
                    name={r.player.name || "Unknown player"}
                    position={r.player.position}
                    tier={r.player.tier}
                    avatarSize={32}
                  >
                    {r.player.team || "FA"}
                  </PlayerIdentity>
                </td>
                <td className="px-2 text-right tabular-nums whitespace-nowrap" >{usageArrow(r.usage)}</td>
                <td className="px-2 text-right tabular-nums">{r.ppg != null ? r.ppg.toFixed(1) : "—"}</td>
                <td className="px-2 text-right tabular-nums">{r.rank != null ? `${r.player.position}${r.rank}` : "—"}</td>
                <td className="px-2 text-right" style={{ color: r.tier === "weak" ? "var(--color-success)" : "var(--color-text-secondary)" }}>{r.tier ? r.tier[0].toUpperCase() + r.tier.slice(1) : "—"}</td>
                <td className="px-2 text-right tabular-nums">{money(r.value)}</td>
                <td className="px-2 text-right tabular-nums font-bold" style={{ color: r.delta != null && r.delta > 0 ? "var(--color-success)" : "var(--color-text-secondary)" }}>{formatDelta(r.delta)}</td>
                <td className="px-2 text-right">{r.fits ? <ToneBadge label={r.fits} color="var(--color-accent)" /> : <span style={{ color: "var(--color-text-muted)" }}>—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
