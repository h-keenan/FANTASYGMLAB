"use client";

import { Delta } from "@/components/ui/Delta";
import { Tag } from "@/components/ui/Tag";
import { simGradeTone, type SimGradeTone } from "@/lib/simGrade";
import {
  METAL_BASE,
  moveChip,
  shieldLabel,
  stepChevrons,
  stepFraction,
  type RankInfo,
  type RankMetal,
  type RankStep,
} from "@/lib/simLeagueRanks";

/** The grade colours the whole sim uses (colour with meaning: green A to slate F, never red). The letter is always printed. */
const GRADE_COLOR: Record<SimGradeTone, string> = {
  "grade-a": "var(--color-grade-a)",
  "grade-b": "var(--color-grade-b)",
  "grade-c": "var(--color-grade-c)",
  "grade-d": "var(--color-grade-d)",
  "grade-f": "var(--color-grade-f)",
};

const SHIELD = "M20 2 L36 8 V22 C36 33 29 40 20 44 C11 40 4 33 4 22 V8 Z";

/**
 * THE rank shield: one vector, five metals and three steps (one, two or three chevrons for III, II, I). No images. The metal is the
 * one colour; the fill is a light wash of it and the rim and chevrons mix it with the text colour, so it reads in light and dark.
 * Mobile twin: components/SimRankShield.tsx. Named by its rank (`aria-label`) unless `decorative` (the rank is printed beside it).
 */
export function RankShield({ rank, size = 36, decorative = false }: { rank: { metal: RankMetal; step: RankStep; label: string }; size?: number; decorative?: boolean }) {
  const base = METAL_BASE[rank.metal];
  const ink = `color-mix(in srgb, ${base} 62%, var(--color-text-primary))`;
  return (
    <svg
      width={size}
      height={(size * 46) / 40}
      viewBox="0 0 40 46"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : shieldLabel(rank)}
      aria-hidden={decorative ? true : undefined}
      focusable={false}
      className="shrink-0"
      data-testid="rank-shield"
      data-metal={rank.metal}
      data-step={rank.step}
    >
      <path d={SHIELD} fill={`color-mix(in srgb, ${base} 34%, transparent)`} stroke={ink} strokeWidth={2} strokeLinejoin="round" />
      {stepChevrons(rank.step).map((y) => (
        <path key={y} d={`M13 ${y} L20 ${y - 5} L27 ${y}`} fill="none" stroke={ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

/** The season grade as a ring with the letter inside, in the shared grade colour. */
export function GradeRing({ letter, size = 72 }: { letter: string; size?: number }) {
  const color = GRADE_COLOR[simGradeTone(letter)];
  return (
    <span
      role="img"
      aria-label={`Season grade ${letter}`}
      data-testid="grade-ring"
      data-grade={letter}
      className="inline-flex shrink-0 items-center justify-center font-extrabold"
      style={{ width: size, height: size, borderRadius: "var(--radius-pill)", border: `4px solid ${color}`, background: `color-mix(in srgb, ${color} 14%, transparent)`, fontSize: size * 0.36 }}
    >
      <span aria-hidden="true">{letter}</span>
    </span>
  );
}

/** The progress inside the current step. A bar and the number beside it, never colour alone. */
export function RankBar({ rank, label }: { rank: RankInfo; label: string }) {
  const pct = Math.round(stepFraction(rank) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      data-testid="rank-bar"
      style={{ height: 8, borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)", overflow: "hidden" }}
    >
      <div style={{ width: `${pct}%`, height: "100%", borderRadius: "var(--radius-pill)", background: "var(--color-accent-strong)" }} />
    </div>
  );
}

/** The change in points: a gain is the shared green delta, any other change is a neutral tag (a loss is never red). */
export function MoveChip({ change }: { change: number }) {
  const chip = moveChip(change);
  if (chip.tone === "positive") return <Delta value={change} pill testId="rank-change" />;
  return (
    <span aria-label={chip.spoken} data-testid="rank-change" data-tone="neutral">
      <Tag label={chip.text} tone="neutral" />
    </span>
  );
}
