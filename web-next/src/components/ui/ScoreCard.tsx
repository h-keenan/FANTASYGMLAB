"use client";

import type { ReactNode } from "react";

import { TickNumber } from "@/components/TickNumber";
import { Icon } from "@/components/ui/Icon";
import { useIsNarrow } from "@/components/useIsNarrow";
import { SCORE_CARD, type ScoreCardView } from "@/lib/scoreCard";

/**
 * THE score card (twin of mobile/src/components/ScoreCard.tsx; facts in lib/scoreCard.ts). Every place that draws a fantasy
 * matchup uses it: Today, the Matchup page, Fantasy Sim home (solo and friends leagues). It is content, not a container: the
 * caller puts it in its own glass card (one glow card per page) and adds what belongs to that page under it.
 *
 * Top line: the week (15px semibold) left, the caller's status or time (14px muted) right. Then two halves: the crest at each
 * outer edge, the big score toward the middle (the leader in primary text, the other side muted, equal scores both primary),
 * the team name under the crest (wraps, never cut) and the record. Then an 8px bar split at the win chance (accent for you,
 * neutral for them) and a line with "57% to win" and what the scores are ("Projected", "Live", "Final"). No win chance: no bar
 * and no number. Red is never used: losing is simply the muted side.
 */

export interface ScoreCardSide {
  name: string;
  /** 13px muted line under the name (the record). */
  record?: string | null;
  /** The crest at the given size; wrap it in the tap target that opens the team sheet. */
  crest: (size: number) => ReactNode;
  /** Wraps the name and record in the tap target that opens the same team sheet. Plain text when absent. */
  wrapName?: (content: ReactNode) => ReactNode;
}

export interface ScoreCardIds {
  root?: string;
  mine?: string;
  theirs?: string;
  score?: string;
  oppScore?: string;
  bar?: string;
  win?: string;
  toggle?: string;
  week?: string;
  status?: string;
}

const MUTED = "var(--color-text-muted)";
const PRIMARY = "var(--color-text-primary)";

function Half({ side, score, primary, end, crest, testId, scoreTestId }: { side: ScoreCardSide; score: string | null; primary: boolean; end: boolean; crest: number; testId?: string; scoreTestId?: string }) {
  const crestNode = <span className="shrink-0">{side.crest(crest)}</span>;
  const text = (
    <span className={`flex max-w-full min-w-0 flex-col gap-0.5 ${end ? "items-end text-right" : "items-start text-left"}`}>
      <span className="block max-w-full text-body font-semibold [overflow-wrap:break-word] [hyphens:none]" style={{ color: PRIMARY }}>{side.name}</span>
      {side.record ? <span className="text-label" style={{ color: MUTED }}>{side.record}</span> : null}
    </span>
  );
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${end ? "items-end text-right" : "items-start text-left"}`} data-testid={testId}>
      <div className="flex w-full min-w-0 items-center gap-1.5">
        {end ? null : crestNode}
        <span className={`min-w-0 flex-1 ${end ? "text-left" : "text-right"}`}>{score != null ? <ScoreNumber text={score} primary={primary} testId={scoreTestId} /> : null}</span>
        {end ? crestNode : null}
      </div>
      {side.wrapName ? side.wrapName(text) : text}
    </div>
  );
}

function ScoreNumber({ text, primary, testId }: { text: string; primary: boolean; testId?: string }) {
  const narrow = useIsNarrow();
  return (
    <span className="whitespace-nowrap font-bold tabular-nums leading-none" style={{ fontSize: narrow ? SCORE_CARD.scoreNarrow : SCORE_CARD.score, letterSpacing: narrow ? "-0.03em" : undefined, color: primary ? PRIMARY : MUTED }} data-testid={testId}>
      <TickNumber value={Number(text)} />
    </span>
  );
}

export function ScoreCard({
  view,
  mine,
  theirs,
  emptyText,
  noWinText,
  expanded,
  onToggle,
  controls,
  ids = {},
}: {
  view: ScoreCardView;
  mine: ScoreCardSide;
  theirs: ScoreCardSide;
  /** Said between the crests when neither score exists yet ("Games have not started"). */
  emptyText?: string;
  /** Said on the bottom line when there is no win chance ("Win chance not modeled"); nothing when absent. */
  noWinText?: string;
  /** With `onToggle` the bottom line is one button (a chevron shows it opens details). */
  expanded?: boolean;
  onToggle?: () => void;
  controls?: string;
  ids?: ScoreCardIds;
}) {
  const narrow = useIsNarrow();
  const crest = narrow ? SCORE_CARD.crestNarrow : SCORE_CARD.crest;
  const hasScores = view.mine != null && view.theirs != null;
  const mineLeads = view.leader === "mine" || view.leader === "even";
  const theirsLeads = view.leader === "theirs" || view.leader === "even";
  const winText = view.winText ?? noWinText ?? null;
  const bottomLeft = (
    <span className="inline-flex items-center gap-1 text-body font-semibold" style={{ color: view.winText ? "var(--color-accent)" : MUTED }} data-testid={ids.win}>
      {view.pct != null ? (
        <span>
          <TickNumber value={view.pct} decimals={0} />
          {"% to win"}
        </span>
      ) : (
        winText
      )}
      {onToggle ? <Icon name={expanded ? "chevron-up" : "chevron-down"} size="sm" /> : null}
    </span>
  );
  const bottomRight = view.basisLabel ? (
    <span className="text-body-sm" style={{ color: MUTED }}>{view.basisLabel}</span>
  ) : null;
  return (
    <div className="mx-auto flex w-full flex-col gap-3" style={{ maxWidth: SCORE_CARD.maxWidth }} role="group" aria-label={view.label} data-testid={ids.root ?? "score-card"}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-body font-semibold" style={{ color: PRIMARY }} data-testid={ids.week}>{view.week}</span>
        {view.status ? <span className="min-w-0 text-right text-body-sm" style={{ color: MUTED }} data-testid={ids.status}>{view.status}</span> : null}
      </div>
      <div className="grid grid-cols-2 gap-x-1.5">
        <Half side={mine} score={view.mine} primary={mineLeads} end={false} crest={crest} testId={ids.mine} scoreTestId={ids.score} />
        <Half side={theirs} score={view.theirs} primary={theirsLeads} end crest={crest} testId={ids.theirs} scoreTestId={ids.oppScore} />
      </div>
      {hasScores || !emptyText ? null : <p className="m-0 text-center text-body-sm" style={{ color: MUTED }} data-testid={ids.score}>{emptyText}</p>}
      {view.pct != null ? (
        <div
          className="flex w-full overflow-hidden"
          style={{ height: SCORE_CARD.bar, borderRadius: "var(--radius-pill)", background: "color-mix(in srgb, var(--color-text-muted) 30%, var(--color-surface-muted))" }}
          role="img"
          aria-label={`Win chance ${view.pct}%`}
          data-testid={ids.bar}
          data-pct={view.pct}
        >
          <div className="h-full" style={{ width: `${view.pct}%`, borderRadius: "var(--radius-pill)", background: "var(--color-accent)" }} />
        </div>
      ) : null}
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={controls}
          className="flex w-full items-center justify-between gap-3 text-left"
          style={{ minHeight: "var(--touch-target-min)", color: "inherit" }}
          data-testid={ids.toggle}
        >
          {bottomLeft}
          {bottomRight}
        </button>
      ) : winText || bottomRight ? (
        <div className="flex items-center justify-between gap-3">
          {bottomLeft}
          {bottomRight}
        </div>
      ) : null}
    </div>
  );
}

/** The Matchup page's headline: 22px bold ("You lead by 8.6") and the rest of the sentence on its own 15px line. */
export function ScoreHeadline({ title, detail, testId }: { title: string; detail?: string | null; testId?: string }) {
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <h2 className="m-0 font-bold leading-tight" style={{ fontSize: SCORE_CARD.headline, color: PRIMARY }}>{title}</h2>
      {detail ? <p className="m-0 text-body" style={{ color: "var(--color-text-secondary)" }}>{detail}</p> : null}
    </div>
  );
}
