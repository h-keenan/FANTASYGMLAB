"use client";

import { useId, useState, type ReactNode } from "react";

import { FitText } from "@/components/ui/FitText";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import type { TradeVerdict } from "@/lib/api";
import {
  impactTiles,
  scoreChips,
  signedScore,
  suggestedAction,
  tradeScoreOf,
  type ImpactTile,
  type ScoreChip,
} from "@/lib/tradeVerdictHero";
import { shortSummary } from "@/lib/verdictText";
import { Icon } from "@/components/ui/Icon";

const ACTION_COLOR: Record<TradeVerdict["tone"], string> = {
  accept: "var(--color-success)",
  counter: "var(--color-warning)",
  decline: "var(--color-warning)",
  fair: "var(--color-text-secondary)",
};

function chipTone(chip: ScoreChip): "success" | "warning" | "neutral" {
  if (chip.value > 0) return "success";
  if (chip.value < 0) return "warning";
  return "neutral";
}

/**
 * The one verdict hero: headline from the verdict, the suggested action with its short reason, and ONE explained number
 * (the engine's trade score) with the chips that build it up (Market + Injury + Roster fit = total). No other number
 * about "who wins" sits next to it. Mobile twin: components/TradeVerdictHero.tsx.
 */
export function TradeVerdictHero({ verdict, headerExtra }: { verdict: TradeVerdict; headerExtra?: ReactNode }) {
  const score = tradeScoreOf(verdict);
  const chips = scoreChips(verdict);
  const action = suggestedAction(verdict);
  const color = ACTION_COLOR[verdict.tone];
  // The short reason is the next move (or the roster impact); the "why" sentence lives in the Why row, never twice.
  const reason = shortSummary(verdict.counter_guidance || verdict.roster_summary || "");
  const headline = verdict.value_summary || verdict.ui_verdict;
  return (
    <section
      className="open-section flex flex-col items-start gap-2"
      data-testid="verdict-hero"
      aria-label="Trade verdict"
    >
      <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>
        Trade verdict
      </span>
      <h2 className="m-0 text-3xl font-bold leading-tight [text-wrap:balance]" data-testid="verdict-headline" style={{ color: "var(--color-text-primary)" }}>
        {headline}
      </h2>
      <p className="m-0 flex max-w-full flex-wrap items-baseline gap-x-2 text-sm" data-testid="verdict-action" style={{ color }}>
        <strong className="font-bold">Suggest: {action}</strong>
        {reason ? <span className="text-xs font-semibold [text-wrap:balance]">{reason}</span> : null}
      </p>
      <p className="m-0 text-sm [text-wrap:balance]" data-testid="verdict-score-line" style={{ color: "var(--color-text-secondary)" }}>
        <strong className="tabular-nums" style={{ color: "var(--color-text-primary)" }}>{signedScore(score)}</strong> trade score
        {chips ? ": what the market says, then what injuries and your lineup change." : "."}
      </p>
      {chips ? (
        <ul className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0" data-testid="score-buildup" aria-label="How the trade score adds up">
          {chips.map((chip) => (
            <li key={chip.key} data-chip-value={chip.value}>
              <SurfaceChipPill
                chip={{ key: chip.key, label: `${chip.label} ${signedScore(chip.value)}`, tone: chipTone(chip) }}
                testId={`score-chip-${chip.key}`}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {headerExtra}
    </section>
  );
}

function ImpactValue({ tile }: { tile: ImpactTile }) {
  return (
    <>
      <FitText className="font-bold tabular-nums" testId={`impact-${tile.key}-value`} style={{ color: tile.value > 0 ? "var(--color-delta-up)" : tile.value < 0 ? "var(--color-delta-down)" : "var(--color-delta-flat)" }}>
        {tile.text}
      </FitText>
      <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{tile.caption}</span>
    </>
  );
}

/** This week / Rest of season (with its spread) / Future (value): three glass tiles from the lineup model. */
export function ImpactTiles({ verdict }: { verdict: TradeVerdict }) {
  const tiles = impactTiles(verdict);
  if (!tiles) return null;
  return (
    <div className="open-section grid grid-cols-3 gap-3" data-testid="impact-tiles">
      {tiles.map((tile) => (
        <div key={tile.key} className="flex min-w-0 flex-col items-start gap-0.5" data-testid={`impact-${tile.key}`}>
          <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{tile.kicker}</span>
          <ImpactValue tile={tile} />
        </div>
      ))}
    </div>
  );
}

/** One compact fact row: a label, two lines of text, a chevron; the full detail opens on tap. */
export function FactRow({ label, color, summary, children, testId }: { label: string; color: string; summary: ReactNode; children?: ReactNode; testId: string }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const hasBody = children != null && children !== false;
  return (
    <div className="flex min-w-0 flex-col" data-testid={testId} style={{ borderTop: "1px solid var(--color-border)" }}>
      <button
        type="button"
        className="flex w-full min-w-0 items-start gap-3 py-2 text-left"
        style={{ background: "none", border: 0, color: "inherit", minHeight: "var(--touch-target-min)", cursor: hasBody ? "pointer" : "default" }}
        aria-expanded={hasBody ? open : undefined}
        aria-controls={hasBody ? bodyId : undefined}
        onClick={() => hasBody && setOpen((v) => !v)}
      >
        <span className="w-16 shrink-0 pt-0.5 text-body-sm font-semibold" style={{ color }}>{label}</span>
        <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-primary)" }}>{summary}</span>
        {hasBody ? <span aria-hidden="true" className="shrink-0 text-caption" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-up" : "chevron-down"} size="sm" /></span> : null}
      </button>
      {hasBody ? (
        <Collapse open={open}>
          <div id={bodyId} className="flex flex-col gap-2 pb-3 text-sm" style={{ color: "var(--color-text-secondary)" }}>{children}</div>
        </Collapse>
      ) : null}
    </div>
  );
}
