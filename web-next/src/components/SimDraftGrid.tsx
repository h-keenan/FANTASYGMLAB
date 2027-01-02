"use client";

import { useEffect, useMemo, useRef } from "react";

import { EmptyState } from "@/components/EmptyState";
import { SimDraftEmblem } from "@/components/SimDraftHero";
import { positionColorVar } from "@/lib/playerPresentation";
import { simDraftBoardGrid, simDraftGridFocus } from "@/lib/simDraft";
import { simPlayerAnatomyRef, type SimDraftState, type SimGamePlayer } from "@/lib/simGame";
import { PlayerName } from "@/components/PlayerName";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";

const COL = 112;

/**
 * Rounds x teams draft board. Picks are tinted by position, your column is
 * outlined, the pick on the clock pulses an accent ring. The grid scrolls
 * horizontally inside its own box; the page never does.
 */
export function SimDraftGrid({ draft, teams, onOpen }: { draft: SimDraftState; teams: number; onOpen: (player: SimGamePlayer) => void }) {
  const grid = useMemo(() => simDraftBoardGrid(draft, teams), [draft, teams]);
  const box = useRef<HTMLDivElement>(null);
  // The pick on the clock is scrolled into view (as the app's grid does): across to its column, down to its round, whenever
  // the clock moves. A 1384px grid in a 590px box otherwise opens with the clock cell and your column off screen.
  const focus = useMemo(() => (draft.status === "in_progress" ? simDraftGridFocus(grid, draft.pick_no) : null), [grid, draft.pick_no, draft.status]);
  const focusKey = focus ? `${focus.row}:${focus.col}` : "";
  useEffect(() => {
    const scroller = box.current;
    const cell = scroller?.querySelector<HTMLElement>("[data-clock-cell]");
    if (!scroller || !cell) return;
    const a = scroller.getBoundingClientRect();
    const b = cell.getBoundingClientRect();
    const left = Math.max(0, scroller.scrollLeft + (b.left - a.left) - 40 - COL / 2);
    const top = Math.max(0, scroller.scrollTop + (b.top - a.top) - 60);
    if (typeof scroller.scrollTo === "function") scroller.scrollTo({ left, top });
    else {
      scroller.scrollLeft = left;
      scroller.scrollTop = top;
    }
  }, [focusKey]);
  if (grid.teams.length === 0) return <EmptyState title="No board yet" subtitle="The draft grid shows up once teams are set." />;
  return (
    <section className="flex flex-col gap-2" aria-label="Draft board grid">
      <div ref={box} className="overflow-auto" style={{ maxHeight: "70vh", borderRadius: "var(--radius-control)", border: "var(--border-width-default) solid var(--color-border)" }} data-testid="draft-grid-scroll">
        <table className="border-collapse" style={{ minWidth: 40 + grid.teams.length * COL }}>
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20" style={{ width: 40, background: "var(--color-bg)" }} aria-label="Round" />
              {grid.teams.map((t) => (
                <th key={t.team_id} className="sticky top-0 z-10 p-1" style={{ width: COL, background: "var(--color-bg)", borderBottom: t.is_you ? "3px solid var(--color-accent)" : "var(--border-width-default) solid var(--color-border)" }}>
                  <span className="flex flex-col items-center gap-0.5">
                    <SimDraftEmblem name={t.name} you={t.is_you} />
                    <span className="max-w-full break-words leading-tight text-caption font-bold" style={{ color: t.is_you ? "var(--color-accent)" : "var(--color-text-muted)", width: COL - 8 }}>{t.is_you ? "You" : t.name}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row, i) => (
              <tr key={i}>
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap px-1 text-center text-caption font-extrabold tabular-nums" style={{ width: 40, minWidth: 40, background: "var(--color-bg)", color: "var(--color-text-muted)" }}>R{i + 1}</th>
                {row.map((cell, c) => {
                  const you = grid.teams[c].is_you;
                  const colorVar = cell.pick ? positionColorVar(cell.pick.player.pos) : undefined;
                  const clock = !cell.pick && cell.pickNo === draft.pick_no && draft.status === "in_progress";
                  const tint = colorVar ? `var(${colorVar})` : null;
                  return (
                    <td key={cell.teamId} data-clock-cell={clock ? "true" : undefined} className="p-0.5" style={{ width: COL, background: you ? "var(--color-accent-soft)" : undefined }}>
                      {cell.pick ? (
                        <button
                          type="button"
                          onClick={() => onOpen(cell.pick!.player)}
                          className="flex w-full items-center gap-1.5 px-1 text-left"
                          style={{
                            height: 44,
                            borderRadius: 8,
                            background: tint ? `color-mix(in srgb, ${tint} 22%, transparent)` : "var(--color-surface-muted)",
                            borderLeft: `3px solid ${tint ?? "var(--color-border-strong)"}`,
                          }}
                          aria-label={`Pick ${cell.pick.pick_no}: ${cell.pick.player.name}, ${cell.pick.player.pos}`}
                        >
                          <PlayerAvatarSlot player={simPlayerAnatomyRef(cell.pick.player)} tier="dense" nonInteractive="the pick button around it opens the player" />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <PlayerName name={cell.pick.player.name} className="w-full text-caption font-bold" />
                            <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{cell.pick.player.pos} · #{cell.pick.pick_no}</span>
                          </span>
                        </button>
                      ) : (
                        <span
                          className="flex items-center justify-center text-caption tabular-nums"
                          style={{
                            height: 44,
                            borderRadius: 8,
                            color: clock ? "var(--color-action)" : "var(--color-text-muted)",
                            border: clock ? "2px solid var(--color-action)" : "var(--border-width-default) dashed var(--color-border)",
                          }}
                        >
                          {cell.pickNo ?? ""}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
