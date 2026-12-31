"use client";

import { useMemo, useState } from "react";
import { Button, Surface } from "@/components/ui/kit";
import { PlayerIdentity } from "@/components/PlayerRow";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import type { WaiverBoardPlayerRef } from "@/lib/waiverBoard";
import { PositionBadge } from "@/components/PositionBadge";
import { HeroCard } from "@/components/ui/HeroCard";
import { Tag } from "@/components/ui/Tag";
import { Collapse } from "@/components/ui/Presence";
import { SectionTitle } from "@/components/ui/TitleKit";
import { abbreviatePlayerName } from "@/lib/formatPlayerName";
import type { TagTone } from "@/lib/uiPrimitives";
import { heroPickView, maxPickGain, moreCountLabel, neverPlayedChip, pickDetailChips, pickRowView, seeAllLabel, topCountLabel, WAIVER_LIST_SHOWN, WAIVER_PICK_COPY, type PickTone } from "@/lib/waiverPickView";
import { SectionHeading } from "@/components/SectionHeading";
import { ToneBadge } from "@/components/ToneBadge";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import { injuryGapNote, waiverBoardChips, type SurfaceChip } from "@/lib/computedSurface";
import { ViewTabs } from "@/components/ui/ViewTabs";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import type { WaiverPlayer } from "@/lib/api";
import {
  BOARD_CATEGORY_BLURB,
  BOARD_CHIP_LABEL,
  EXPLORE_SORT_LABEL,
  addDropLine,
  dropCostLine,
  boardColumns,
  boardHero,
  evidenceRows,
  exploreRows,
  formatDelta,
  signalsConfidence,
  bestMoveReason,
  signalsLine,
  sortExplore,
  stashSlot,
  usageArrow,
  type BoardCategory,
  type ExploreSort,
  type WaiverBoard,
  type WaiverBoardItem,
} from "@/lib/waiverBoard";
import { Icon } from "@/components/ui/Icon";

/**
 * The Waiver Board (modules/waiver_board.py): the always-useful half of Waivers. A hero line with what was checked, one
 * "Best move today" card with its evidence rows, why it won and "N of 4 signals agree", compact category cards (top 2 + see more),
 * and a "Not shown today" box with the honest reason for each empty category. Presentation only: every sentence comes
 * from lib/waiverBoard.ts, which the app shares. Basic usage (snaps, volume) is free for everyone.
 */

function money(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** One add or drop player on the shared compact player card: avatar, "J. Surname", position, opens the quick view. */
function PairPlayer({ p, testId }: { p: WaiverBoardPlayerRef; testId: string }) {
  return (
    <span className="min-w-0 flex-1 basis-40">
      <CompactPlayerCard player={{ id: p.player_id, name: p.name ?? "Unknown player", position: p.position }} shortName testId={testId} />
    </span>
  );
}

function PairLine({ item }: { item: WaiverBoardItem }) {
  const { add, drop } = item.add_drop;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0" data-testid="board-add-drop" aria-label={addDropLine(item)}>
      <span className="font-bold" style={{ color: "var(--color-success)" }}>Add</span>
      <PairPlayer p={add} testId="board-add-player" />
      {drop ? (
        <>
          <span className="font-bold" style={{ color: "var(--color-warning)" }}>Drop</span>
          <PairPlayer p={drop} testId="board-drop-player" />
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

/** Trending adds, the matchup and the injury gap as compact chips; the gap chip opens its note on tap. */
function BoardDataChips({ item, chips }: { item: WaiverBoardItem; chips: SurfaceChip[] }) {
  const [open, setOpen] = useState(false);
  const note = injuryGapNote(item);
  if (chips.length === 0) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="board-data-chips">
        {chips.map((chip) =>
          chip.key === "injury_gap" && note ? (
            <Button key={chip.key} variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <SurfaceChipPill chip={{ ...chip, label: `${chip.label} ${open ? "\u25B4" : "\u25BE"}` }} testId="board-injury-chip" />
            </Button>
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

const TAG_TONE: Record<PickTone, TagTone> = { positive: "positive", caution: "caution", accent: "accent", neutral: "neutral" };

/** The glass "Why this add" block: reason, signals, evidence rows and the add/drop math. Inside the hero. */
function WhyBlock({ item, reason }: { item: WaiverBoardItem; reason: string | null }) {
  const rows = evidenceRows(item);
  return (
    <div className="flex flex-col gap-2" data-testid="best-move">
      {reason ? <p className="m-0 text-body-sm font-semibold" style={{ color: "var(--color-text-primary)" }} data-testid="best-move-reason">{reason}</p> : null}
      <div className="glass-nested flex flex-col" style={{ borderRadius: "var(--radius-md, 14px)" }}>
        {rows.map((r, i) => (
          <div
            key={r.signal}
            className="flex items-baseline justify-between gap-3 px-3 py-1.5"
            style={i > 0 ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}
            data-testid={`evidence-${r.signal}`}
          >
            <span className="text-caption  font-bold shrink-0" style={{ color: "var(--color-text-muted)" }}>{r.label}</span>
            <span className="text-body-sm text-right min-w-0" style={{ color: r.tone === "good" ? "var(--color-success)" : "var(--color-text-secondary)" }}>{r.text}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2" data-testid="signals-agree">
        <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>{signalsLine(item)}</span>
        <Tag label={signalsConfidence(item)} tone="accent" />
      </div>
      <PairLine item={item} />
      <DropCost item={item} />
    </div>
  );
}

/** The one recommended pickup: photo, name, the value gain in green, drop-versus-add split bar and one Review button. */
function BestAddHero({ item, reason }: { item: WaiverBoardItem; reason: string | null }) {
  const { openPlayer } = usePlayerQuickView();
  const [why, setWhy] = useState(false);
  const view = heroPickView(item, abbreviatePlayerName);
  return (
    <div data-testid="best-add-hero">
      <HeroCard
        kicker={WAIVER_PICK_COPY.heroKicker}
        title={view.title}
        subtitle={view.subtitle}
        leading={<PlayerAvatarSlot player={{ id: item.player_id, name: item.name ?? "Player", position: item.position, team: item.team, age: item.age, tier: item.tier }} tier="sheet" />}
        stats={view.gain ? [{ value: view.gain.value, label: view.gain.label, money: true }] : undefined}
        primaryLabel={WAIVER_PICK_COPY.reviewAdd}
        onPrimary={() => openPlayer({ ...(item as WaiverPlayer), sourceLabel: "Waivers" })}
      >
        {view.split ? (
          <div className="flex flex-col gap-1.5" data-testid="best-add-split">
            <div className="flex items-baseline justify-between gap-2 text-body-sm">
              <span style={{ color: "var(--color-text-secondary)" }}>{view.split.dropLabel}</span>
              <span className="font-semibold text-right" style={{ color: "var(--color-success)" }}>{view.split.addLabel}</span>
            </div>
            <div className="flex h-2.5 gap-[3px]" role="img" aria-label={`${view.split.dropLabel}. ${view.split.addLabel}.`}>
              <span style={{ width: `${Math.round(view.split.dropFraction * 100)}%`, borderRadius: "var(--radius-pill) 3px 3px var(--radius-pill)", background: "var(--color-text-muted)" }} />
              <span className="room-bar-fill" style={{ flex: 1, borderRadius: "3px var(--radius-pill) var(--radius-pill) 3px", background: "linear-gradient(90deg, color-mix(in srgb, var(--color-success) 60%, transparent), var(--color-success))" }} />
            </div>
          </div>
        ) : null}
        <Button
          variant="ghost"
          fullWidth
          aria-expanded={why}
          onClick={() => setWhy((o) => !o)}
          data-testid="best-add-why-toggle"
          className="justify-between"
        >
          <span>{why ? WAIVER_PICK_COPY.whyHide : WAIVER_PICK_COPY.whyToggle}</span>
          <span aria-hidden="true" style={{ display: "inline-block", color: "var(--color-text-secondary)", transition: "transform var(--motion-base) var(--ease-out)", transform: why ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
        </Button>
        <Collapse open={why}><WhyBlock item={item} reason={reason} /></Collapse>
      </HeroCard>
    </div>
  );
}

/** One pick: photo, name and position, value, gain chip, matchup chip, Review, gain bar; the card expands in place for the why. */
function PickCard({ item, maxGain }: { item: WaiverBoardItem; maxGain: number }) {
  const { openPlayer } = usePlayerQuickView();
  const [open, setOpen] = useState(false);
  const view = pickRowView(item, abbreviatePlayerName, maxGain);
  const chips = waiverBoardChips(item);
  const matchup = chips.find((c) => c.key === "matchup");
  const rest = chips.filter((c) => c.key !== "matchup");
  const detail = pickDetailChips(item);
  const neverPlayed = neverPlayedChip(item);
  return (
    <div data-testid="board-item" data-category={item.category}>
    <Surface padding="lg" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <PlayerAvatarSlot player={{ id: item.player_id, name: item.name ?? "Player", position: item.position, team: item.team, age: item.age, tier: item.tier }} tier="card" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="text-body-lg font-bold" style={{ color: "var(--color-text-primary)" }}>{view.title}</span>
            <PositionBadge position={item.position} />
          </div>
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{view.sub}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span className="text-title font-bold tabular-nums" style={{ color: "var(--color-text-primary)" }}>{view.value}</span>
          <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{view.valueLabel}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {view.gain ? <Tag label={view.gain.label} tone={TAG_TONE[view.gain.tone]} testId="pick-gain" /> : null}
        {neverPlayed ? <Tag label={neverPlayed.label} tone={TAG_TONE[neverPlayed.tone]} testId="pick-never-played" /> : null}
        {matchup ? <SurfaceChipPill chip={matchup} testId="board-chip-matchup" /> : null}
        <span className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => openPlayer({ ...(item as WaiverPlayer), sourceLabel: "Waivers" })}>{WAIVER_PICK_COPY.review}</Button>
      </div>
      {view.gainFill > 0 ? (
        <span className="block h-[7px] w-full" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={`Value gain ${view.gain?.label ?? ""}`}>
          <span className="room-bar-fill block h-full" style={{ width: `${Math.round(view.gainFill * 100)}%`, borderRadius: "var(--radius-pill)", background: "linear-gradient(90deg, color-mix(in srgb, var(--color-success) 60%, transparent), var(--color-success))" }} />
        </span>
      ) : null}
      <Collapse open={open}>
        <div className="flex flex-col gap-2 pt-3" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="board-item-detail">
          <p className="m-0 text-body" style={{ color: "var(--color-text-primary)" }}>{item.why}</p>
          {detail.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {detail.map((chip) => <Tag key={chip.label} label={chip.label} tone={TAG_TONE[chip.tone]} />)}
            </div>
          ) : null}
          <BoardDataChips item={item} chips={rest} />
          <PairLine item={item} />
          <DropCost item={item} />
        </div>
      </Collapse>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="board-item-toggle"
        className="gap-1 self-end"
      >
        {open ? WAIVER_PICK_COPY.showFewer : WAIVER_PICK_COPY.expandHint}
        <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
      </Button>
    </Surface>
    </div>
  );
}

/** A pickup list: a title with "top 3 of N", the top three picks, and a "See all N" row that expands the rest in place. */
function PickList({ category, label, items, count }: { category: BoardCategory; label: string; items: WaiverBoardItem[]; count: number }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const maxGain = maxPickGain(items);
  const total = items.length;
  const canExpand = total > WAIVER_LIST_SHOWN;
  const head = canExpand ? items.slice(0, WAIVER_LIST_SHOWN) : items;
  const rest = canExpand ? items.slice(WAIVER_LIST_SHOWN) : [];
  const noun = label.toLowerCase();
  const top = topCountLabel(total);
  return (
    <section className="flex flex-col gap-2" data-testid={`board-card-${category}`} aria-label={label}>
      <SectionTitle icon="addDrop" topic="waivers" right={<span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{open && canExpand ? `all ${total}` : (top ?? String(count))}</span>}>{label}</SectionTitle>
      <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{BOARD_CATEGORY_BLURB[category]}</p>
      <div className="enter-list flex flex-col gap-3">
        {head.map((item) => <PickCard key={item.player_id} item={item} maxGain={maxGain} />)}
        {canExpand ? (
          <Collapse open={open}>
            <div className="flex flex-col gap-3">{rest.map((item) => <PickCard key={item.player_id} item={item} maxGain={maxGain} />)}</div>
          </Collapse>
        ) : null}
        {canExpand ? (
          <Button
            variant="ghost"
            fullWidth
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            data-testid={`board-card-${category}-expand`}
            className="justify-between"
          >
            <span>{seeAllLabel(noun, total, WAIVER_LIST_SHOWN, open)}</span>
            <span className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
              {open ? null : moreCountLabel(total)}
              <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
            </span>
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export function WaiverBoardSection({ board }: { board: WaiverBoard; addNowHref?: string | null }) {
  const hero = boardHero(board);
  const stash = stashSlot(board);
  const columns = boardColumns(board);
  const visible = columns.filter((c) => c.items.length > 0);
  return (
    <div className="flex flex-col gap-4" data-testid="waiver-board">
      {board.best_move ? (
        <BestAddHero item={board.best_move} reason={bestMoveReason(board)} />
      ) : (
        <section className="glass-surface flex flex-col gap-2 p-4" aria-labelledby="board-hero-heading">
          <h2 id="board-hero-heading" className="m-0 text-title font-bold">{hero.headline}</h2>
          <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{hero.sub}</p>
        </section>
      )}
      <p className="m-0 text-label" style={{ color: "var(--color-text-secondary)" }} data-testid="board-hero-chips">{hero.chips.join(" · ")}</p>
      {stash ? (
        <div data-testid="board-stash-slot"><Surface padding="md" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Tag label={stash.label} tone="accent" />
            <span className="text-body font-bold" style={{ color: "var(--color-text-primary)" }}>{stash.name}</span>
          </div>
          <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{stash.sub}</p>
          {stash.why ? <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{stash.why}</p> : null}
        </Surface></div>
      ) : null}
      {visible.map((c) => (
        <PickList key={c.key} category={c.key} label={c.label} items={c.items} count={c.count} />
      ))}
      {board.not_shown.length > 0 ? (
        <section className="glass-surface flex flex-col gap-2 p-3" aria-labelledby="not-shown-heading" data-testid="board-not-shown">
          <h3 id="not-shown-heading" className="m-0 text-body-sm font-bold">Not shown today</h3>
          {board.not_shown.map((n) => (
            <p key={n.category} className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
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
  const th = "text-caption  font-bold text-right px-2 py-1 whitespace-nowrap";
  return (
    <section className="desk-wide flex flex-col gap-2" aria-labelledby="explore-all-heading" data-testid="waiver-explore-table">
      <SectionHeading><span id="explore-all-heading">Explore all {players.length}</span></SectionHeading>
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
        Value gained is measured against your cheapest cut{board?.cut?.name ? ` (${board.cut.name})` : ""}. Roster % is not tracked, so it is not shown.
      </p>
      <ViewTabs label="Sort by" value={sort} options={SORT_OPTIONS} onChange={setSort} />
      <div className="glass-surface overflow-x-auto">
        <table className="w-full text-sm" style={{ borderCollapse: "collapse", minWidth: "34rem" }}>
          <thead>
            <tr style={{ color: "var(--color-text-muted)" }}>
              <th scope="col" className="text-caption  font-bold text-left px-2 py-1">Player</th>
              <th scope="col" className={th}>Usage</th>
              <th scope="col" className={th}>PPG</th>
              <th scope="col" className={th}>Rank</th>
              <th scope="col" className={th}>Sched</th>
              <th scope="col" className={th}>Value</th>
              <th scope="col" className={th}>Gain</th>
              <th scope="col" className={th}>Fits</th>
            </tr>
          </thead>
          <tbody className="enter-list">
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
                <td className="px-2 text-right min-w-[7rem]" data-testid="explore-fits">{r.fits ? <ToneBadge label={r.fits} color="var(--color-accent)" /> : <span style={{ color: "var(--color-text-muted)" }}>—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
