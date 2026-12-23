"use client";

import { OverlayPortal } from "@/components/ui/OverlayPortal";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { Button } from "@/components/Button";
import { SimPlayerChip } from "@/components/SimGameParts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { Icon } from "@/components/ui/Icon";
import { Collapse } from "@/components/ui/Presence";
import type { SimDraftPick } from "@/lib/simGame";
import { SIM_BANNER_FADE_MS, simBannerAnnouncement, simBannerDismissVisible, simBannerEyebrow, simBannerMoreCount, simBannerRemainingMs, simBannerSwipedUp, simBoardRows, simMomentShortName, simPickBoardNote, simPickMomentGrade, simWeekStamp, type SimMomentTone } from "@/lib/simMoments";
import { useReducedMotion } from "@/lib/useMotion";
import { useSimCelebrations } from "@/lib/useSimCelebrations";

const eyebrow: CSSProperties = { color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" };
const toneColor = (tone: SimMomentTone): string => (tone === "good" ? "var(--color-success)" : tone === "warm" ? "var(--color-warning)" : "var(--color-text-secondary)");

function GradeDisc({ letter, tone, size = 56, pop = false }: { letter: string; tone: SimMomentTone; size?: number; pop?: boolean }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-extrabold ${pop ? "enter-pop" : ""}`}
      style={{ width: size, height: size, fontSize: size * 0.42, border: `2px solid ${toneColor(tone)}`, color: toneColor(tone), background: "var(--color-surface-primary)" }}
      data-testid="pick-grade"
    >
      {letter}
    </span>
  );
}

/**
 * The draft-pick banner (Celebrations on, your pick only): a slim frosted card pinned under the top edge with the pick already
 * revealed. It is not a dialog: no scrim, no scroll lock, no focus move, so the board under it stays scrollable and tappable
 * (and the Sim scroll keeper has nothing to restore). `queue` is newest first; a newer pick replaces the visible one in place and
 * older ones fold into a "+N more" chip. Tap expands to "Your board so far"; X clears the visible pick, swipe up or Escape clears
 * all. It dismisses itself 6s after the last pick arrived (paused while expanded or touched, never past 8s without interaction).
 */
export function SimPickBanner({ queue, board, onQueue }: { queue: SimDraftPick[]; board: SimDraftPick[]; onQueue: (next: SimDraftPick[]) => void }) {
  const visible = queue[0] ?? null;
  const [expanded, setExpanded] = useState(false);
  const [touched, setTouched] = useState(false);
  const shownAt = useRef<number | null>(null);
  const wasPaused = useRef(true);
  const dragY = useRef<number | null>(null);
  const swiped = useRef(false);
  const has = visible !== null;
  const pickNo = visible?.pick_no ?? null;
  const paused = expanded || touched;

  const clearAll = () => {
    setExpanded(false);
    setTouched(false);
    onQueue([]);
  };
  const clearAllRef = useRef(clearAll);
  useEffect(() => {
    clearAllRef.current = clearAll;
  });

  // The 6s / 8s clock. Restarts when a pick arrives or the player lets go; the 8s ceiling counts from when it last went up untouched.
  useEffect(() => {
    if (!has) {
      shownAt.current = null;
      wasPaused.current = true;
      return;
    }
    if (paused) {
      wasPaused.current = true;
      return;
    }
    const now = Date.now();
    if (shownAt.current === null || wasPaused.current) shownAt.current = now;
    wasPaused.current = false;
    const id = setTimeout(() => clearAllRef.current(), simBannerRemainingMs(now, now, shownAt.current));
    return () => clearTimeout(id);
  }, [has, pickNo, paused]);

  useEffect(() => {
    if (!has) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearAllRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [has]);

  if (!visible) return null;
  const grade = simPickMomentGrade(visible.value_over_adp);
  const more = simBannerMoreCount(queue.length);
  const rows = simBoardRows(board, visible, true);
  return (
    <OverlayPortal>
      <div className="pointer-events-none fixed inset-x-2 z-[70] flex justify-center" style={{ top: "calc(env(safe-area-inset-top, 0px) + var(--space-2, 8px))" }}>
        <div
          className="glass-surface pointer-events-auto relative w-full max-w-md overflow-hidden"
          style={{ border: "1px solid var(--color-accent)", boxShadow: "0 0 0 1px var(--color-accent-soft, transparent), 0 8px 24px rgba(0, 0, 0, 0.35)", touchAction: "pan-x" }}
          data-testid="pick-banner"
          onPointerDown={(e) => {
            dragY.current = e.clientY;
            swiped.current = false;
            setTouched(true);
          }}
          onPointerUp={(e) => {
            const dy = dragY.current === null ? 0 : e.clientY - dragY.current;
            dragY.current = null;
            setTouched(false);
            if (simBannerSwipedUp(dy)) {
              swiped.current = true;
              clearAll();
            }
          }}
          onPointerCancel={() => {
            dragY.current = null;
            setTouched(false);
          }}
        >
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{simBannerAnnouncement(visible)}</div>
          <div key={visible.pick_no} className="flex items-stretch" style={{ animation: `sim-banner-fade ${SIM_BANNER_FADE_MS}ms linear` }}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} your pick: ${visible.player.name}`}
              onClick={() => {
                if (swiped.current) return;
                setExpanded((v) => !v);
              }}
              className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 py-2 pl-3 text-left"
            >
              <PlayerAvatar playerId={visible.player.headshot_id ?? null} name={visible.player.name} position={visible.player.pos} team={visible.player.team} size={40} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-warning)", letterSpacing: "var(--letter-spacing-badge)" }}>{simBannerEyebrow(visible)}</span>
                <span className="text-base font-extrabold whitespace-nowrap">{simMomentShortName(visible.player.name)}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>
                  <PositionBadge position={visible.player.pos} />
                  <span className="whitespace-nowrap">{visible.player.team ?? ""}</span>
                  <span className="whitespace-nowrap font-bold" style={{ color: toneColor(grade.tone) }}>{grade.line}</span>
                </span>
              </span>
              {more ? (
                <span className="shrink-0 rounded-full px-2 py-0.5 text-caption font-bold" style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)" }} data-testid="pick-banner-more">+{more} more</span>
              ) : null}
              <GradeDisc letter={grade.letter} tone={grade.tone} size={36} />
            </button>
            <button
              type="button"
              aria-label="Dismiss your pick"
              onClick={() => onQueue(simBannerDismissVisible(queue))}
              className="flex h-11 w-11 shrink-0 items-center justify-center self-center"
              style={{ color: "var(--color-text-secondary)" }}
            >
              <Icon name="close" size="md" />
            </button>
          </div>
          {!expanded && !more ? <p className="px-3 pb-1.5 text-center text-caption" style={{ color: "var(--color-text-muted)" }}>Tap to expand · swipe up to dismiss</p> : null}
          <Collapse open={expanded}>
            <div className="flex flex-col gap-3 px-3 pb-3 pt-2" style={{ borderTop: "1px solid var(--color-border)" }}>
              <span className="text-caption font-extrabold uppercase" style={eyebrow}>Your board so far</span>
              {rows.map((r) => {
                const g = simPickMomentGrade(r.value_over_adp);
                return (
                  <div key={r.pick_no} className="flex items-center gap-2" data-testid="board-row">
                    <SimPlayerChip player={r.player} size={32} quick shortName className="min-w-0 flex-1" extra={<span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Rd {r.round}, #{r.pick_no}</span>} />
                    <div className="flex flex-col items-center">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-caption font-extrabold" style={{ border: `1px solid ${toneColor(g.tone)}`, color: toneColor(g.tone) }}>{g.letter}</span>
                      <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{simPickBoardNote(r.value_over_adp)}</span>
                    </div>
                  </div>
                );
              })}
              <div className="flex gap-2">
                <Button fullWidth variant="ghost" onClick={() => setExpanded(false)}>Collapse</Button>
                <Button fullWidth variant="primary" onClick={clearAll}>Continue</Button>
              </div>
            </div>
          </Collapse>
        </div>
      </div>
    </OverlayPortal>
  );
}

const ROLL_MS = 900;

/**
 * The week moment, under the final score: "Scores rolling in..." while the numbers count up, then the win / loss stamp with the
 * record, the move in the standings and one line on why. Renders nothing when Celebrations is off (the plain result stays).
 */
export function SimWeekStamp({ recap }: { recap: Parameters<typeof simWeekStamp>[0] }) {
  const [on] = useSimCelebrations();
  const reduced = useReducedMotion();
  const stamp = simWeekStamp(recap);
  const [rolled, setRolled] = useState(reduced);
  useEffect(() => {
    if (reduced) return;
    const id = setTimeout(() => setRolled(true), ROLL_MS);
    return () => clearTimeout(id);
  }, [reduced]);
  if (!on || !stamp) return null;
  if (!rolled) return <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="week-rolling">Scores rolling in...</p>;
  return (
    <div className="flex flex-col items-center gap-2 enter-pop" data-testid="week-stamp">
      <span
        className="flex h-20 w-20 items-center justify-center rounded-full text-4xl font-extrabold"
        style={{ border: `4px solid ${toneColor(stamp.tone)}`, color: toneColor(stamp.tone), background: "var(--color-surface-primary)" }}
        aria-label={stamp.letter === "W" ? "Win" : stamp.letter === "L" ? "Loss" : "Tie"}
      >
        {stamp.letter}
      </span>
      <p className="text-base font-extrabold">{stamp.caption}</p>
      {stamp.note ? <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{stamp.note}</p> : null}
    </div>
  );
}
