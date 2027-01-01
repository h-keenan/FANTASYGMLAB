"use client";

import { useId, type ReactNode } from "react";

import { MotionIn } from "@/components/Motion";
import { SimMoreNote } from "@/components/SimMoreNote";
import { SimGlyph } from "@/components/SimGlyph";
import { topicVar } from "@/lib/destinationAccent";
import { IconTileFrame } from "@/components/ui/ExpandHeader";
import { TILE_GLYPH, TILE_SIZE } from "@/lib/topicColors";
import { Toggle } from "@/components/Toggle";
import { SIM_DIFFICULTY_COPY, type SimDifficulty, type SimGlyphName } from "@/lib/simGame";
import { SIM_DIFFICULTY_CARDS, SIM_SETUP_CARDS, SIM_SETUP_STEPS, simSetupStepLabel, type SimSetupCardId } from "@/lib/simSetupView";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * Building blocks of the Fantasy Sim "New game" form: glass section cards (icon + title + live one-line summary),
 * labelled fields with readable helper text, switch rows that live inside a card, selectable difficulty tiles and the
 * live "your league" summary. Shared glass surface, tokens and motion only (docs/ui-patterns.md); the mobile twin is
 * mobile/src/components/SimSetupParts.tsx and both read lib/simSetupView.ts.
 */

const HELP_STYLE = { color: "var(--color-text-secondary)" } as const;

/** The tinted glyph chip that leads every card and row title (decorative: the text beside it always says the same). */
export function GlyphChip({ glyph, size = TILE_SIZE }: { glyph: SimGlyphName; size?: number }) {
  return (
    <IconTileFrame color={topicVar("sim")} size={size} testId="glyph-chip">
      <SimGlyph name={glyph} size={size === TILE_SIZE ? TILE_GLYPH : Math.round((size * 0.625) / 4) * 4} />
    </IconTileFrame>
  );
}

/** A glass section: glyph chip, bold title, a one-line accent summary that follows the choices, an optional action, then the content. */
export function InfoCard({
  glyph,
  title,
  summary,
  testId,
  summaryTestId,
  headingId,
  index = 0,
  count = 1,
  action,
  children,
}: {
  glyph: SimGlyphName;
  title: string;
  summary?: string;
  testId?: string;
  summaryTestId?: string;
  headingId?: string;
  index?: number;
  count?: number;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const autoId = useId();
  const labelId = headingId ?? autoId;
  return (
    <MotionIn index={index} count={count}>
      <section className="glass-surface flex flex-col gap-4 p-4 min-w-0" aria-labelledby={labelId} data-testid={testId}>
        <header className="flex items-center gap-3 min-w-0">
          <GlyphChip glyph={glyph} />
          <div className="min-w-0 flex flex-1 flex-col">
            <h3 id={labelId} className="text-base font-extrabold leading-tight">{title}</h3>
            {summary ? <p className="text-label leading-snug break-words" style={{ color: "var(--color-accent)" }} data-testid={summaryTestId}>{summary}</p> : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </header>
        {children}
      </section>
    </MotionIn>
  );
}

/** A solo-setup card: the same InfoCard, its glyph, title and test ids from SIM_SETUP_CARDS. */
export function SetupCard({ id, summary, index = 0, count = 1, children }: { id: SimSetupCardId; summary: string; index?: number; count?: number; children: ReactNode }) {
  const card = SIM_SETUP_CARDS[id];
  return (
    <InfoCard glyph={card.glyph} title={card.title} summary={summary} index={index} count={count} headingId={`sim-setup-${id}`} testId={`sim-setup-card-${id}`} summaryTestId={`sim-setup-summary-${id}`}>
      {children}
    </InfoCard>
  );
}

/** Seats as a bar: one segment a seat, people lit, AI dim. Decorative; the count and the legend are text beside it. */
export function SeatBar({ people, total }: { people: number; total: number }) {
  return (
    <div className="flex gap-1" aria-hidden="true" data-testid="seat-bar">
      {Array.from({ length: Math.max(total, 0) }, (_, i) => (
        <span
          key={i}
          data-filled={i < people ? "true" : "false"}
          className="flex-1"
          style={{ height: 8, borderRadius: "var(--radius-pill)", background: i < people ? "var(--color-accent)" : "color-mix(in srgb, var(--color-text-primary) 14%, transparent)" }}
        />
      ))}
    </div>
  );
}

/** A labelled control with a readable helper line (13px, secondary ink). */
export function SetupField({ label, note, children, id }: { label: string; note?: string; children: ReactNode; id?: string }) {
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <span className="text-sm font-bold" id={id}>{label}</span>
      {children}
      {note ? <SimMoreNote>{note}</SimMoreNote> : null}
    </div>
  );
}

/** A quiet helper paragraph inside a card. */
export function SetupNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return <SimMoreNote testId={testId}>{children}</SimMoreNote>;
}

/** Switch rows grouped in one inset tile with hairline dividers, so toggles never float loose. */
export function SetupToggleGroup({ children }: { children: ReactNode }) {
  return (
    <div className="glass-input flex flex-col min-w-0" style={{ padding: "0 var(--space-md)" }} role="group">
      {children}
    </div>
  );
}

export function SetupToggleRow({
  label,
  note,
  checked,
  onChange,
  first = false,
  glyph,
  disabled = false,
  reason,
}: {
  label: string;
  note: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  first?: boolean;
  /** A small glyph chip before the label. */
  glyph?: SimGlyphName;
  disabled?: boolean;
  /** Why the switch is disabled, in a few words, under the note. */
  reason?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2" style={first ? undefined : { borderTop: "1px solid var(--glass-input-border)" }}>
      {glyph ? <GlyphChip glyph={glyph} size={32} /> : null}
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-sm font-bold">{label}</span>
        <SimMoreNote>{note}</SimMoreNote>
        {disabled && reason ? <p className="text-label leading-snug" style={HELP_STYLE}>{reason}</p> : null}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

/** Three tappable difficulty tiles with a short descriptor each; the chosen one gets the cyan glass glow. */
export function DifficultyTiles({ values, active, onSelect }: { values: SimDifficulty[]; active: SimDifficulty; onSelect: (value: SimDifficulty) => void }) {
  const radios = useRadioGroup(values.indexOf(active));
  return (
    <div {...radios.group} aria-label="Difficulty" className="flex flex-col gap-2">
      {values.map((value, i) => {
        const on = value === active;
        return (
          <button
            key={value}
            type="button"
            {...radios.item(i)}
            onClick={() => onSelect(value)}
            className="flex items-center gap-3 text-left min-w-0"
            data-selected={on ? "true" : "false"}
            style={{
              minHeight: "var(--touch-target-min)",
              padding: "var(--space-sm) var(--space-md)",
              borderRadius: "var(--radius-control)",
              border: `1px solid ${on ? "var(--color-accent)" : "var(--glass-input-border)"}`,
              background: on ? "color-mix(in srgb, var(--color-accent) 12%, var(--glass-input-bg))" : "var(--glass-input-bg)",
              boxShadow: on ? "0 0 0 1px color-mix(in srgb, var(--color-accent) 35%, transparent), 0 0 18px color-mix(in srgb, var(--color-accent) 22%, transparent)" : "none",
              transition: "background var(--motion-fast) var(--ease-out), box-shadow var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out)",
            }}
          >
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center justify-center"
              style={{
                width: 20,
                height: 20,
                borderRadius: "var(--radius-pill)",
                border: `2px solid ${on ? "var(--color-accent)" : "var(--color-border-strong)"}`,
                background: on ? "var(--color-accent)" : "transparent",
                color: "var(--color-on-accent)",
              }}
            >
              {on ? <SimGlyph name="check" size={12} /> : null}
            </span>
            <span className="flex flex-col min-w-0">
              <span className="text-sm font-extrabold">
                {SIM_DIFFICULTY_COPY[value].label}
                <span className="font-semibold" style={{ color: on ? "var(--color-accent)" : "var(--color-text-secondary)" }}> · {SIM_DIFFICULTY_CARDS[value].tagline}</span>
              </span>
              <span className="text-label leading-snug" style={HELP_STYLE}>{SIM_DIFFICULTY_CARDS[value].detail}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The live "your league" card: gold kicker, the headline sentence, glass chips, then the detail line(s). */
export function SetupSummaryCard({ headline, chips, detail, testId }: { headline: string; chips: string[]; detail: string; testId: string }) {
  return (
    <MotionIn>
      <section
        className="glass-surface premium-glow-card flex flex-col gap-3 p-4 min-w-0"
        aria-label="Your league"
        data-testid="sim-setup-hero"
        style={{ borderTop: "3px solid var(--color-accent)" }}
      >
        <p className="text-xs  font-extrabold" style={{ color: "var(--color-premium)", letterSpacing: "var(--letter-spacing-badge)" }}>Your league</p>
        <p className="text-lg font-extrabold leading-snug" aria-live="polite">{headline}</p>
        <ul className="flex flex-wrap gap-2" aria-label="League at a glance">
          {chips.map((chip) => (
            <li
              key={chip}
              className="text-label font-bold"
              style={{
                padding: "4px 12px",
                borderRadius: "var(--radius-pill)",
                color: "var(--color-accent)",
                background: "color-mix(in srgb, var(--color-accent) 12%, transparent)",
                border: "1px solid color-mix(in srgb, var(--color-accent) 30%, transparent)",
              }}
            >
              {chip}
            </li>
          ))}
        </ul>
        <SimMoreNote testId={testId}>{detail}</SimMoreNote>
      </section>
    </MotionIn>
  );
}

/** The 3-step setup header (Team, Difficulty, League): numbered glass pills, the lit one is the current step. Every step is tappable. */
export function SetupStepper({ active, onSelect }: { active: number; onSelect: (index: number) => void }) {
  return (
    <ol className="m-0 flex list-none gap-2 p-0" aria-label="Setup steps" data-testid="sim-setup-stepper">
      {SIM_SETUP_STEPS.map((step, index) => {
        const on = index === active;
        return (
          <li key={step.id} className="min-w-0 flex-1">
            <button
              type="button"
              aria-current={on ? "step" : undefined}
              aria-label={simSetupStepLabel(index)}
              onClick={() => onSelect(index)}
              className="flex w-full min-w-0 items-center justify-center gap-2 text-label font-extrabold"
              style={{
                minHeight: "var(--touch-target-min)",
                borderRadius: "var(--radius-pill)",
                border: `1px solid ${on ? "var(--color-accent)" : "var(--glass-input-border)"}`,
                background: on ? "color-mix(in srgb, var(--color-accent) 14%, var(--glass-input-bg))" : "var(--glass-input-bg)",
                color: on ? "var(--color-accent)" : "var(--color-text-secondary)",
              }}
            >
              <span aria-hidden="true">{index + 1}</span>
              <span className="truncate" aria-hidden="true">{step.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Sticky action bar: stays above the safe area while the form scrolls. */
/** `quiet` is the one secondary action under the row (starting before the last step); the row holds Back and the step's one primary. */
export function SetupStickyBar({ children, warning, quiet }: { children: ReactNode; warning?: string | null; quiet?: ReactNode }) {
  return (
    <div
      className="sticky bottom-0 z-10 -mx-4 px-4 pt-3 flex flex-col gap-2"
      data-testid="sim-setup-bar"
      style={{
        paddingBottom: "max(var(--space-md), env(safe-area-inset-bottom))",
        background: "var(--glass-bg)",
        backdropFilter: "blur(28px) saturate(180%)",
        borderTop: "1px solid var(--glass-divider)",
      }}
    >
      {warning ? <p className="text-label" role="status" style={{ color: "var(--color-warning)" }}>{warning}</p> : null}
      <div className="flex items-center gap-2">{children}</div>
      {quiet ? <div className="flex justify-center">{quiet}</div> : null}
    </div>
  );
}
