"use client";

import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { SimAchievementsModule } from "@/components/SimAchievements";
import type { SimAchievementsPayload } from "@/lib/simAchievements";

import { useCallback, useEffect, useRef, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { OffseasonGlyph } from "@/components/OffseasonGlyph";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PillRow } from "@/components/PillRow";
import { SimDraftTrade } from "@/components/SimDraftTrade";
import { SimDraftRow } from "@/components/SimDraftBoard";
import { SimRosterStrip } from "@/components/SimRosterStrip";
import { SimRookieOverview } from "@/components/SimDraftOverview";
import { CompactModule } from "@/components/ui/CompactModule";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { simRookieSummaryParts, simSuppressedBadges } from "@/lib/simDraft";
import { simRookieTradeTabs } from "@/lib/simRookieTrade";
import {
  offseasonAgingParts,
  offseasonLogParts,
  offseasonPickCountParts,
  offseasonPicksParts,
  offseasonRetireParts,
  offseasonRosterParts,
  offseasonSeasonParts,
  offseasonStepper,
  type OffseasonStepperItem,
} from "@/lib/simOffseasonSummary";
import { SimDraftGlyph } from "@/components/SimDraftGlyphs";
import { SimDynastyStrip } from "@/components/SimGameDynasty";
import { SimCollapse, SimGeneratedChip, SimGeneratedNoticeSheet, SimPickLine, SimRookieNoticeGate, useSimPicks } from "@/components/SimGameDynastyParts";
import { SimTeamIdentity } from "@/components/SimTeamIdentity";
import { SimIconButton, SimRosterLine, SimToneBadge, simToneColor, type SimCtx, SimPlayerNameTap } from "@/components/SimGameParts";
import { SimReserveGroups, useSimRosterMoves } from "@/components/SimGameReserves";
import { SkeletonCard, SkeletonList } from "@/components/Skeleton";
import { api } from "@/lib/api";
import {
  simArchiveToYear,
  simFmtPts,
  simMoverText,
  simOffseasonHeading,
  simOffseasonSteps,
  simPicksOf,
  simPlayoffOutcomeTone,
  simPlayoffResultLabel,
  simPositionsFor,
  simReservesOn,
  simPlayerAnatomyRef,
  simRetireesSorted,
  simRookieClassChip,
  simRookieClockLine,
  simRookiePickLine,
  type SimDynastyYear,
  type SimGamePlayer,
  type SimOffseason,
  type SimOffseasonResponse,
  type SimPos,
  type SimTeamRosterResponse,
  simSeasonText,
  simLimitBlocks,
  simOverLimitNote,
} from "@/lib/simGame";
import { playerSurname } from "@/lib/playerNameDisplay";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from "@/lib/loadState";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

type Busy = "start" | "pick" | "auto" | "season" | null;

/**
 * The dynasty offseason, one screen per stage. Review (last season, retirees,
 * aging, your picks), the rookie draft (the board of available rookies), and
 * the roster check before the next season. Each block is collapsible with a
 * summary line first, and the one big button sits at the bottom of the screen.
 */
export function SimGameOffseason({ ctx, onTrade, onTeam }: { ctx: SimCtx; onTrade: () => void; onTeam: () => void }) {
  const { gameId, call } = ctx;
  // The offseason read with the rule that a failed re-read never replaces what is on screen (lib/loadState.ts). `boardPos` is the
  // position filter the loaded rookie board was read for: if the read for a newly picked filter fails, the old filter's rows
  // are not shown as that filter's (see RookieStage).
  const [load, setLoad] = useState<LoadState<{ off: SimOffseason; boardPos: SimPos | "" }>>(LOAD_LOADING);
  const [pos, setPos] = useState<SimPos | "">("");
  const [busy, setBusy] = useState<Busy>(null);
  const [years, setYears] = useState<SimDynastyYear[]>([]);
  const [achievements, setAchievements] = useState<SimAchievementsPayload | null>(null);
  const [attempt, setAttempt] = useState(0);
  const off = load.status === "ready" ? load.data.off : null;

  useEffect(() => {
    let cancelled = false;
    api
      .getSimOffseason(gameId, pos)
      .then((body) => {
        if (cancelled) return;
        const next = body.offseason;
        setLoad((cur) => (next ? loadSucceeded({ off: next, boardPos: pos }) : loadFailed(cur, "Check your connection and try again.")));
      })
      .catch(() => {
        if (!cancelled) setLoad((cur) => loadFailed(cur, "Check your connection and try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, pos, ctx.tick, attempt]);

  // The per-year strip: every finished season (GET /dynasty), loaded once.
  useEffect(() => {
    let cancelled = false;
    api
      .getSimDynasty(gameId)
      .then((body) => {
        if (!cancelled && body.dynasty) {
          setYears(body.dynasty.by_year ?? []);
          setAchievements(body.achievements ?? null);
        }
      })
      .catch(() => {
        /* the strip is optional */
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const apply = useCallback(
    (body: SimOffseasonResponse) => {
      const next = body.offseason;
      if (next) setLoad((cur) => (cur.status === "ready" ? loadSucceeded({ off: next, boardPos: cur.data.boardPos }) : cur));
      if (body.game) ctx.setGame(body.game);
      ctx.bump();
    },
    [ctx],
  );

  const running = useRef(false);
  async function run(kind: Exclude<Busy, null>, fn: () => Promise<SimOffseasonResponse>, message?: (body: SimOffseasonResponse) => string) {
    // A second tap while one step is still running does nothing (the buttons only disable after a render).
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    const body = await call(fn);
    running.current = false;
    setBusy(null);
    if (body) {
      apply(body);
      const text = message?.(body);
      if (text) ctx.notify(text, "success");
    }
  }

  if (load.status === "loading") {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={5} />
      </div>
    );
  }
  if (load.status === "error" || !off) {
    return <EmptyState title={SIM_LOAD_ERROR.offseason} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => { setLoad(LOAD_LOADING); setAttempt((n) => n + 1); }} />;
  }
  const retryRead = () => {
    setLoad((cur) => loadRetrying(cur));
    setAttempt((n) => n + 1);
  };

  const steps = offseasonStepper(simOffseasonSteps(off.stage));

  return (
    <div className="flex flex-col gap-2" data-testid="offseason">
      {load.refreshFailed ? <RefreshFailedStrip onRetry={retryRead} /> : null}
      <OffseasonHero off={off} steps={steps} />

      {years.length > 0 && off.stage === "review" ? <SimDynastyStrip years={years} /> : null}

      {off.stage === "review" ? <SimAchievementsModule payload={achievements} seasonNo={off.season_no} id="offseason.achievements" openOnPhone /> : null}

      {off.stage === "review" ? <ReviewStage off={off} ctx={ctx} years={years} /> : null}
      {off.stage === "rookie_draft" ? (
        <RookieStage
          off={off}
          ctx={ctx}
          pos={pos}
          setPos={setPos}
          boardStale={load.refreshFailed && load.data.boardPos !== pos}
          onRetryBoard={retryRead}
          busy={busy}
          onPick={(player) => run("pick", () => api.pickSimRookie(gameId, player.id), (b) => `Drafted ${player.name}.${(b.made?.length ?? 0) > 1 ? " The AI picks ran up to your next turn." : ""}`)}
        />
      ) : null}
      {off.stage === "cutdown" ? <CutdownStage off={off} ctx={ctx} onTrade={onTrade} onTeam={onTeam} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero: the one big thing on the page. Heading + a compact icon stepper, nothing else.

function OffseasonHero({ off, steps }: { off: SimOffseason; steps: OffseasonStepperItem[] }) {
  return (
    <AccentCard accent="var(--color-accent)" compact as="section" data-testid="offseason-hero">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 break-words text-sm font-extrabold">{simOffseasonHeading(off)}</h2>
        <span className="shrink-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
          Next: season {off.season_no + 1}/{off.seasons} · {off.year}
        </span>
      </div>
      <ol className="flex items-center" aria-label="Offseason steps" data-testid="offseason-stepper">
        {steps.map((step, i) => {
          const color = step.state === "current" ? "var(--color-accent)" : step.state === "done" ? "var(--color-success)" : "var(--color-text-muted)";
          return (
            <li key={step.key} className="flex min-w-0 items-center" style={{ flex: i === steps.length - 1 ? "0 0 auto" : "1 1 0" }} aria-current={step.state === "current" ? "step" : undefined} aria-label={step.aria}>
              <span className="flex shrink-0 flex-col items-center gap-0.5" style={{ minWidth: 52 }}>
                <span
                  className="inline-flex items-center justify-center rounded-full"
                  style={{
                    width: 28,
                    height: 28,
                    color,
                    background: `color-mix(in srgb, ${color} ${step.state === "current" ? 22 : 12}%, transparent)`,
                    boxShadow: `inset 0 0 0 ${step.state === "current" ? 2 : 1}px color-mix(in srgb, ${color} ${step.state === "todo" ? 35 : 80}%, transparent)`,
                  }}
                >
                  {step.state === "done" ? <SimDraftGlyph name="draft" size={14} /> : <OffseasonGlyph name={step.icon} size={14} />}
                </span>
                <span aria-hidden="true" className="text-caption font-bold leading-none" style={{ color: step.state === "todo" ? "var(--color-text-muted)" : "var(--color-text-primary)" }}>
                  {step.short}
                </span>
              </span>
              {i < steps.length - 1 ? <span aria-hidden="true" className="mx-1 mb-3 h-px flex-1" style={{ background: step.state === "done" ? "var(--color-success)" : "var(--color-border-strong)", opacity: step.state === "done" ? 0.7 : 0.4 }} /> : null}
            </li>
          );
        })}
      </ol>
    </AccentCard>
  );
}

// ---------------------------------------------------------------------------
// Review

function ReviewStage({ off, ctx, years }: { off: SimOffseason; ctx: SimCtx; years: SimDynastyYear[] }) {
  const last = off.last_season;
  const lastYear = last ? simArchiveToYear(last) : null;
  const retired = simRetireesSorted(off.retired);
  const yours = retired.filter((r) => r.is_yours);
  const movers = off.movers ?? [];
  const mine = off.your_picks_this_draft ?? [];
  const titles = ctx.game.dynasty?.titles ?? years.filter((y) => y.champion?.is_you).length;
  const classChip = simRookieClassChip(off);
  const [notice, setNotice] = useState(false);
  return (
    <>
      {notice ? <SimGeneratedNoticeSheet onClose={() => setNotice(false)} /> : null}
      {last && lastYear ? (
        <SimCollapse
          title={simSeasonText(last)}
          icon="season"
          parts={offseasonSeasonParts(lastYear, last.champion)}
          tone={last.champion?.is_you ? "success" : "accent"}
          defaultOpen
          testId="off-last-season"
        >
          <div className="flex flex-wrap items-center gap-2">
            <SimToneBadge label={simPlayoffResultLabel(lastYear.playoff_result)} tone={simPlayoffOutcomeTone(lastYear.playoff_result)} size="sm" />
            <span className="text-sm font-bold tabular-nums">{lastYear.record}</span>
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simFmtPts(lastYear.pf)} PF</span>
          </div>
          <p className="text-xs" style={{ color: last.champion?.is_you ? "var(--color-success)" : "var(--color-text-muted)" }}>
            Champion: {last.champion ? `${last.champion.name}${last.champion.is_you ? " (you)" : ""}` : "none"}
            {titles > 0 ? ` · ${titles} title${titles === 1 ? "" : "s"} so far` : ""}
          </p>
          {lastYear.top_scorers.length > 0 ? (
            <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              Top scorers:{" "}
              {lastYear.top_scorers.map((s, i) => (
                <span key={`${s.id}-${i}`}>
                  {i > 0 ? ", " : ""}
                  <SimPlayerNameTap player={s}>{s.name}</SimPlayerNameTap> {s.pts.toFixed(1)}
                </span>
              ))}
            </p>
          ) : null}
        </SimCollapse>
      ) : null}

      <SimCollapse
        title="Retirements"
        icon="retire"
        parts={offseasonRetireParts(retired)}
        tone={yours.length ? "warning" : "muted"}
        defaultOpen={yours.length > 0}
        testId="off-retired"
      >
        {retired.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>No notable retirements this year.</p>
        ) : (
          <ul className="flex flex-col">
            {retired.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                <span className="min-w-0 flex-1">
                  <CompactPlayerCard player={simPlayerAnatomyRef(r)} detail={r.age != null ? `age ${r.age}` : null} testId="retiree-player" />
                </span>
                {r.is_yours ? <SimToneBadge label="Yours" tone="warning" /> : null}
              </li>
            ))}
          </ul>
        )}
      </SimCollapse>

      <SimCollapse
        title="Aging"
        icon="aging"
        parts={offseasonAgingParts(movers)}
        defaultOpen={movers.length > 0}
        testId="off-aging"
      >
        {movers.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Your roster held steady.</p>
        ) : (
          <>
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Change in expected points per game, last season to this one.</p>
            {movers.map((m) => {
              const t = simMoverText(m);
              return (
                <SimRosterLine
                  key={m.id}
                  player={m}
                  onOpen={ctx.openPlayer}
                  trailing={
                    <span className="flex flex-col items-end leading-tight" data-testid="mover">
                      <span className="text-sm font-extrabold tabular-nums" style={{ color: simToneColor(t.tone) }}>
                        <span aria-hidden="true">{t.arrow}</span> {t.delta}
                      </span>
                      {t.age ? <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Age {t.age}</span> : null}
                    </span>
                  }
                />
              );
            })}
          </>
        )}
      </SimCollapse>

      {classChip ? (
        <div className="flex flex-wrap items-center gap-x-2" data-testid="review-class">
          <SimGeneratedChip label={classChip} onInfo={() => setNotice(true)} />
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Preview of the incoming class.</span>
        </div>
      ) : null}

      <SimCollapse
        title="Your picks"
        icon="picks"
        parts={offseasonPicksParts(mine, off.draft.round_count)}
        defaultOpen={mine.length > 0}
        testId="off-picks"
      >
        {mine.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>You traded them all away. You can still trade for picks before the draft starts.</p>
        ) : (
          <ul className="flex flex-col">
            {mine.map((row) => (
              <li key={row.pick} className="flex items-center justify-between gap-2 py-2" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                <span className="text-sm font-bold">{simRookiePickLine(row)}</span>
                {row.traded ? <SimToneBadge label="Traded for" tone="accent" /> : null}
              </li>
            ))}
          </ul>
        )}
      </SimCollapse>
    </>
  );
}

// ---------------------------------------------------------------------------
// Rookie draft

function RookieStage({
  off,
  ctx,
  pos,
  setPos,
  boardStale,
  onRetryBoard,
  busy,
  onPick,
}: {
  off: SimOffseason;
  ctx: SimCtx;
  pos: SimPos | "";
  setPos: (pos: SimPos | "") => void;
  /** The read for the picked position failed, so `off.draft.available` is another filter's rows. */
  boardStale: boolean;
  onRetryBoard: () => void;
  busy: Busy;
  onPick: (player: SimGamePlayer) => void;
}) {
  const d = off.draft;
  const positions = simPositionsFor(ctx.game.settings.slots);
  const mine = off.your_picks_this_draft ?? [];
  const made = d.order.filter((o) => o.made);
  const classChip = simRookieClassChip(off);
  const toMake = mine.filter((m) => !m.made).length;
  const suppressed = simSuppressedBadges(d.available);
  const [notice, setNotice] = useState(false);
  // Your whole roster (veterans plus the rookies drafted so far) for the clock's roster strip; refetched as picks land.
  const teamId = ctx.game.you?.team_id;
  const [rosterPlayers, setRosterPlayers] = useState<SimGamePlayer[]>([]);
  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(ctx.gameId, teamId)
      .then((body) => {
        if (!cancelled && !body.reason) setRosterPlayers(body.players ?? []);
      })
      .catch(() => {
        /* the strip just stays as it was */
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.gameId, teamId, made.length]);
  // The same Trade panel as the first draft's (a game made with draft trades). It stays mounted once opened, so a half-built offer survives a trip back to the board.
  const tabs = simRookieTradeTabs(d.trade);
  const [panel, setPanel] = useState<"draft" | "trade">("draft");
  const [tradeSeen, setTradeSeen] = useState(false);
  const onTrade = Boolean(tabs) && panel === "trade";
  return (
    <>
      {tabs ? (
        <PillRow
          ariaLabel="Rookie draft panels"
          variant="fill"
          options={tabs.map((t) => ({ label: t.label, value: t.key, ...(t.key === "trade" ? { glyph: "trades" as const } : {}) }))}
          active={onTrade ? "trade" : "draft"}
          onSelect={(value) => {
            setPanel(value as "draft" | "trade");
            if (value === "trade") setTradeSeen(true);
          }}
        />
      ) : null}
      {tabs && (tradeSeen || onTrade) ? (
        <div hidden={!onTrade} data-testid="rookie-trade-panel">
          <SimDraftTrade ctx={ctx} onClock={d.your_turn} rules={d.trade?.rules} clockLine={simRookieClockLine(d)} onGoToPick={() => setPanel("draft")} />
        </div>
      ) : null}
      <div hidden={onTrade} className="flex flex-col gap-2" data-testid="rookie-board-panel">
      {classChip ? <SimRookieNoticeGate gameId={ctx.gameId} /> : null}
      {notice ? <SimGeneratedNoticeSheet onClose={() => setNotice(false)} /> : null}
      <p className="sr-only" role="status" data-testid="rookie-clock">{simRookieClockLine(d)}</p>
      <CompactModule
        id="rookie.clock"
        title="Rookie draft"
        testId="rookie-clock-module"
        tone="accent"
        glow={d.your_turn}
        persist={false}
        parts={simRookieSummaryParts(d, toMake)}
        preview={<SimRosterStrip roster={rosterPlayers} slots={ctx.game.settings.slots} rosterLimit={ctx.game.settings.roster_limit} bench={ctx.game.settings.bench} onOpen={ctx.openPlayer} />}
        action={
          d.your_turn && d.available[0] && !boardStale ? (
            <Button size="sm" loading={busy === "pick"} disabled={busy !== null && busy !== "pick"} onClick={() => onPick(d.available[0])}>
              Draft {playerSurname(d.available[0].name)}
            </Button>
          ) : null
        }
      >
        {classChip ? <div><SimGeneratedChip label={classChip} onInfo={() => setNotice(true)} /></div> : null}
        <div data-testid="rookie-mine">
          <p className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>Your picks: {mine.filter((m) => m.made).length} of {mine.length} made</p>
          {mine.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>You have no picks in this draft.</p>
          ) : (
            <ul className="flex flex-col">
              {mine.map((row) => (
                <li key={row.pick} className="flex items-center justify-between gap-2 py-2" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                  <span className="text-sm font-bold">{simRookiePickLine(row)}</span>
                  {row.made ? <SimToneBadge label={row.made.pos} tone="success" /> : d.on_clock?.pick === row.pick ? <SimToneBadge label="On the clock" tone="accent" /> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CompactModule>
      <SimRookieOverview order={d.order} onClockPick={d.on_clock?.pick} round={d.on_clock?.round ?? 1} made={made.length} total={d.total} />

      <section className="flex flex-col gap-2" aria-label="Available rookies">
        <PillRow
          ariaLabel="Position filter"
          variant="scroll"
          options={[{ label: "All", value: "" }, ...positions.map((p) => ({ label: p, value: p }))]}
          active={pos}
          onSelect={(value) => setPos(value as SimPos | "")}
        />
        {boardStale ? (
          <EmptyState title="These rookies didn't load" subtitle="Check your connection and try again." actionLabel="Try again" onAction={onRetryBoard} />
        ) : d.available.length === 0 ? (
          <EmptyState title="No rookies left that match" subtitle="Try a different position." />
        ) : (
          <div className="flex flex-col">
            {d.available.map((player) => (
              <SimDraftRow
                key={player.id}
                player={player}
                suppressBadges={suppressed}
                onOpen={ctx.openPlayer}
                onGeneratedInfo={() => setNotice(true)}
                actions={
                  d.your_turn ? (
                    <SimIconButton primary label={`Draft ${player.name}`} busy={busy === "pick"} disabled={busy !== null && busy !== "pick"} onClick={() => onPick(player)}>
                      <SimDraftGlyph name="draft" />
                    </SimIconButton>
                  ) : null
                }
              />
            ))}
          </div>
        )}
      </section>

      <SimCollapse title="Draft log" icon="log" parts={offseasonLogParts(made.length, d.total)} testId="rookie-log">
        {made.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>No picks yet.</p>
        ) : (
          <ol className="flex flex-col">
            {[...made].reverse().slice(0, 30).map((row) => (
              <li key={row.pick} className="flex items-center justify-between gap-2 py-1.5 text-xs" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                <span className="min-w-0">
                  <span className="font-bold tabular-nums">#{row.n}</span> {row.made ? <SimPlayerNameTap player={row.made}>{row.made.name}</SimPlayerNameTap> : null} <span style={{ color: "var(--color-text-muted)" }}>({row.made?.pos})</span>
                </span>
                <span className="shrink-0" style={{ color: row.is_yours ? "var(--color-accent)" : "var(--color-text-muted)" }}>{row.is_yours || !row.team_name ? "You" : <SimTeamIdentity name={row.team_name} seat={row.team_id} size="inline" bold={false} nameClassName="text-xs" />}</span>
              </li>
            ))}
          </ol>
        )}
      </SimCollapse>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Roster check

function CutdownStage({ off, ctx, onTrade, onTeam }: { off: SimOffseason; ctx: SimCtx; onTrade: () => void; onTeam: () => void }) {
  const { gameId, game, call } = ctx;
  const teamId = game.you?.team_id;
  const [roster, setRoster] = useState<SimTeamRosterResponse | null>(null);
  // The roster read failed (nothing to show yet): said with Retry, never a loading skeleton that never ends.
  const [rosterFailed, setRosterFailed] = useState(false);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  const picks = useSimPicks(ctx);
  const r = off.roster;

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, teamId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) setRosterFailed(true);
        else {
          setRosterFailed(false);
          setRoster(body);
        }
      })
      .catch(() => {
        // The summary above still works; the list says it did not load.
        if (!cancelled) setRosterFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, teamId, ctx.tick, rosterAttempt]);

  async function cut(player: SimGamePlayer) {
    const body = await call(() => api.cutSimPlayer(gameId, player.id));
    if (body) {
      ctx.notify(`Cut ${player.name}.`, "success");
      ctx.bump();
      await ctx.reloadGame();
    } else {
      // The failure itself was already announced; refetch so the list shows what the server really has.
      ctx.bump();
      await ctx.reloadGame();
    }
  }

  const over = r.cuts_needed > 0;
  const blocks = over && simLimitBlocks(r);
  const players = roster?.players ?? [];
  const reservesOn = simReservesOn(game.settings, roster?.reserves ?? r.reserves);
  const reserveState = { reserves: roster?.reserves ?? r.reserves, rosterSize: r.size, rosterLimit: r.limit };
  const handleFor = useSimRosterMoves({
    ctx,
    state: reserveState,
    taxi: roster?.taxi ?? r.taxi ?? [],
    roster: players,
    onCut: cut,
    onMoved: (_, player, to) => {
      ctx.notify(`${player.name} ${to === "ir" ? "is on IR" : to === "taxi" ? "is on the taxi squad" : "is back on your roster"}.`, "success");
      ctx.bump();
    },
  });
  const myPicks = simPicksOf(picks, teamId);
  const rosterSuppressed = simSuppressedBadges(players);
  return (
    <>
      <p className="sr-only" role={blocks ? "alert" : "status"} data-testid="roster-check">
        {blocks ? `Cut ${r.cuts_needed} player${r.cuts_needed === 1 ? "" : "s"} to start the season.` : over ? simOverLimitNote(r.cuts_needed) : "Your roster is ready for the season."} {r.size} of {r.limit} roster spots. IR and taxi players do not count.
      </p>
      <SimCollapse
        title="Roster"
        icon="roster"
        tone={blocks || over ? SIM_NEGATIVE_TONE : "success"}
        glow={Boolean(blocks)}
        defaultOpen={Boolean(blocks)}
        parts={offseasonRosterParts(r, players)}
        action={
          off.can_trade ? (
            <SimIconButton size={44} width={44} label="Shop a trade" onClick={onTrade}>
              <OffseasonGlyph name="trade" />
            </SimIconButton>
          ) : (
            <SimIconButton size={44} width={44} label="Open Team tab" onClick={onTeam}>
              <OffseasonGlyph name="team" />
            </SimIconButton>
          )
        }
        testId="cutdown-roster"
      >
        {off.can_trade ? (
          <div className="flex justify-end">
            <SimIconButton size={36} width={36} label="Open Team tab" onClick={onTeam}>
              <OffseasonGlyph name="team" />
            </SimIconButton>
          </div>
        ) : null}
        {players.length === 0 && rosterFailed ? (
          <EmptyState title="Your roster didn't load" subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => { setRosterFailed(false); setRosterAttempt((n) => n + 1); }} />
        ) : players.length === 0 ? (
          <SkeletonList label="your roster" count={5} />
        ) : (
          players.map((player) => (
            <SimRosterLine
              key={player.id}
              player={player}
              suppressBadges={rosterSuppressed}
              onOpen={ctx.openPlayer}
              move={handleFor(player, { noBlock: true })}
            />
          ))
        )}
      </SimCollapse>

      {reservesOn ? (
        <SimReserveGroups ir={roster?.ir ?? r.ir ?? []} taxi={roster?.taxi ?? r.taxi ?? []} state={reserveState} openPlayer={ctx.openPlayer} handleFor={handleFor} />
      ) : null}
      {handleFor.roomSheet}

      {game.settings.mode === "dynasty" && myPicks.length > 0 ? (
        <SimCollapse title="Future picks" icon="picks" parts={offseasonPickCountParts(myPicks.length)} testId="cutdown-picks">
          {myPicks.map((pick) => (
            <SimPickLine key={pick.id} pick={pick} draftYear={picks?.draft_year} />
          ))}
        </SimCollapse>
      ) : null}

    </>
  );
}
