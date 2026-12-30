"use client";

import { useId, useState, type ReactNode } from "react";

import { FitText } from "@/components/ui/FitText";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import { Tile } from "@/components/ui/Tile";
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
      className="glass-surface flex flex-col items-center gap-2 p-4 text-center"
      data-testid="verdict-hero"
      aria-label="Trade verdict"
      style={{ borderRadius: "var(--radius-panel)", borderLeft: `var(--border-width-semantic) solid ${color}` }}
    >
      <span className="text-caption font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
        Trade verdict
      </span>
      <h2 className="m-0 text-3xl font-black leading-tight [text-wrap:balance]" data-testid="verdict-headline" style={{ color: "var(--color-text-primary)" }}>
        {headline}
      </h2>
      <span
        className="inline-flex max-w-full flex-wrap items-baseline justify-center gap-x-2 px-3 py-1 text-sm"
        data-testid="verdict-action"
        style={{ color, borderRadius: "var(--radius-pill)", background: `color-mix(in srgb, ${color} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` }}
      >
        <strong className="font-black">Suggest: {action}</strong>
        {reason ? <span className="text-xs font-semibold [text-wrap:balance]">{reason}</span> : null}
      </span>
      <p className="m-0 text-sm [text-wrap:balance]" data-testid="verdict-score-line" style={{ color: "var(--color-text-secondary)" }}>
        <strong className="tabular-nums" style={{ color: "var(--color-text-primary)" }}>{signedScore(score)}</strong> trade score
        {chips ? ": what the market says, then what injuries and your lineup change." : "."}
      </p>
      {chips ? (
        <ul className="m-0 flex list-none flex-wrap items-center justify-center gap-1.5 p-0" data-testid="score-buildup" aria-label="How the trade score adds up">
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
      <FitText className="font-black tabular-nums" testId={`impact-${tile.key}-value`} style={{ color: tile.value > 0 ? "var(--color-delta-up)" : tile.value < 0 ? "var(--color-delta-down)" : "var(--color-delta-flat)" }}>
        {tile.text}
      </FitText>
      <span className="text-caption font-bold" style={{ color: "var(--color-text-secondary)" }}>{tile.caption}</span>
    </>
  );
}

/** This week / Rest of season (with its spread) / Future (value): three glass tiles from the lineup model. */
export function ImpactTiles({ verdict }: { verdict: TradeVerdict }) {
  const tiles = impactTiles(verdict);
  if (!tiles) return null;
  return (
    <div className="grid grid-cols-3 gap-2" data-testid="impact-tiles">
      {tiles.map((tile) => (
        <Tile key={tile.key} kicker={tile.kicker} testId={`impact-${tile.key}`} style={{ height: "auto", minHeight: 92, alignItems: "center", textAlign: "center" }}>
          <ImpactValue tile={tile} />
        </Tile>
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
    <div className="glass-surface flex min-w-0 flex-col" data-testid={testId} style={{ borderRadius: "var(--radius-panel)" }}>
      {(() => {
        const head = (
          <>
            <span className="w-12 shrink-0 pt-0.5 text-caption font-extrabold " style={{ color, letterSpacing: "var(--letter-spacing-badge)" }}>{label}</span>
            <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-primary)" }}>{summary}</span>
            {hasBody ? <span aria-hidden="true" className="shrink-0 text-caption" style={{ color: "var(--color-text-muted)" }}><Icon name={open ? "chevron-up" : "chevron-down"} size="sm" /></span> : null}
          </>
        );
        // A row with nothing to open is plain text, never an inert button in the tab order.
        return hasBody ? (
          <button
            type="button"
            className="flex w-full min-w-0 items-start gap-3 px-3 py-2 text-left"
            style={{ background: "none", border: 0, color: "inherit", minHeight: "var(--touch-target-min)", cursor: "pointer" }}
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((v) => !v)}
          >
            {head}
          </button>
        ) : (
          <div className="flex w-full min-w-0 items-start gap-3 px-3 py-2 text-left" style={{ minHeight: "var(--touch-target-min)" }}>{head}</div>
        );
      })()}
      {hasBody ? (
        <Collapse open={open}>
          <div id={bodyId} className="flex flex-col gap-2 px-3 pb-3 text-sm" style={{ color: "var(--color-text-secondary)" }}>{children}</div>
        </Collapse>
      ) : null}
    </div>
  );
}
