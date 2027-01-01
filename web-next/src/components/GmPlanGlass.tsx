"use client";

import { useState, type ReactNode } from "react";

import { HeroCard } from "@/components/ui/HeroCard";
import { Collapse } from "@/components/ui/Presence";
import { SectionTitle } from "@/components/ui/TitleKit";
import { Tag } from "@/components/ui/Tag";
import type { PlanStep } from "@/lib/gmPlanPlan";
import { GM_PLAN_VIEW_COPY, capList, moreCountLabel, seeAllLabel, topOfLabel, type GmPlanHeroView } from "@/lib/gmPlanView";
import { Icon } from "@/components/ui/Icon";

/**
 * The GM Plan glass modules (twin of mobile/src/components/GmPlanGlass.tsx; every sentence and figure comes from
 * lib/gmPlanView.ts and lib/gmPlanPlan.ts): the hero (the one move, evidence behind a "Why" disclosure), the "Your plan"
 * list capped at the top 3 with a "See all N" row, and a shared capped list for the other GM Plan lists.
 */

function Chevron({ open, quiet = true }: { open: boolean; quiet?: boolean }) {
  return (
    <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" style={{ color: quiet ? "var(--color-text-secondary)" : "var(--color-accent)", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(180deg)" : "none" }}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** The one focal card: stance and window chips, the one move, the evidence line, the one button, and "Why" on demand. */
export function GmPlanHero({ view, why, choices, onPrimary, primaryHref }: { view: GmPlanHeroView; why: ReactNode; /** The three stance choices, inline, while no stance is set. */ choices?: ReactNode; onPrimary?: () => void; primaryHref?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <HeroCard
      title={view.headline}
      subtitle={view.sub || undefined}
      primaryLabel={view.primary?.label}
      primaryHref={primaryHref}
      onPrimary={onPrimary}
      testId="gm-plan-hero"
    >
      {choices}
      {view.chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="gm-plan-hero-chips">
          {view.chips.map((chip) => (
            <Tag key={chip.key} label={chip.label} tone={chip.tone} />
          ))}
        </div>
      ) : null}
      <div className="flex flex-col">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          data-testid="gm-plan-why-toggle"
          className="flex w-full items-center justify-between gap-2 text-body-sm font-semibold"
          style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", cursor: "pointer" }}
        >
          <span>{open ? GM_PLAN_VIEW_COPY.hideWhy : GM_PLAN_VIEW_COPY.why}</span>
          <Chevron open={open} quiet={false} />
        </button>
        <Collapse open={open}>
          <div className="flex flex-col gap-3 pb-1" data-testid="gm-plan-why">
            {why}
          </div>
        </Collapse>
      </div>
    </HeroCard>
  );
}

const TAG_TONE = { success: "positive", accent: "accent", muted: "neutral" } as const;

function PlanRow({ step, index, body, preview, divider }: { step: PlanStep; index: number; body: ReactNode; preview?: ReactNode; divider: boolean }) {
  const [open, setOpen] = useState(false);
  const expandable = Boolean(body);
  const head = (
    <>
      <span className="glass-nested flex shrink-0 items-center justify-center text-body font-bold tabular-nums" style={{ width: 30, height: 30, borderRadius: "var(--radius-md, 10px)", color: "var(--color-accent)" }}>
        {index + 1}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body font-bold [overflow-wrap:anywhere]" style={{ color: "var(--color-text-primary)" }}>{step.title}</span>
        <span className="text-body-sm [overflow-wrap:anywhere]" style={{ color: "var(--color-text-secondary)" }}>{step.summary}</span>
        {preview}
      </span>
      {step.chip ? <Tag label={step.chip.label} tone={TAG_TONE[step.chip.tone]} /> : null}
      {expandable ? <Chevron open={open} /> : null}
    </>
  );
  return (
    <div data-testid={`plan-step-${step.key}`} style={{ borderBottom: divider ? "var(--border-width-default) solid var(--color-border)" : undefined }}>
      {expandable ? (
        <button type="button" aria-expanded={open} aria-label={`${step.title}. ${step.summary}`} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-3 py-3 text-left" style={{ minHeight: "var(--touch-target-min)", cursor: "pointer" }}>
          {head}
        </button>
      ) : (
        <div className="flex w-full items-center gap-3 px-3 py-3">{head}</div>
      )}
      {expandable ? (
        <Collapse open={open}>
          <div className="px-3 pb-3">{body}</div>
        </Collapse>
      ) : null}
    </div>
  );
}

/** "See all N" row shared by the capped GM Plan lists. */
function SeeAllRow({ open, total, noun, onToggle, testId }: { open: boolean; total: number; noun: string; onToggle: () => void; testId: string }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} data-testid={testId} className="flex w-full items-center justify-between px-4 text-body-sm font-semibold" style={{ minHeight: 48, color: "var(--color-accent)", cursor: "pointer" }}>
      <span>{seeAllLabel(total, noun, open)}</span>
      <span className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
        {open ? null : moreCountLabel(total)}
        <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
      </span>
    </button>
  );
}

/** "Your plan": the numbered steps, top 3 with a "See all N steps" row that expands the rest in place; each step opens its evidence on tap. */
export function PlanList({ steps, bodyFor, previewFor }: { steps: PlanStep[]; bodyFor: (step: PlanStep) => ReactNode; previewFor?: (step: PlanStep) => ReactNode }) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  const { head, rest } = capList(steps);
  return (
    <section className="flex flex-col gap-2" aria-label={GM_PLAN_VIEW_COPY.yourPlan} data-testid="gm-plan-list">
      <SectionTitle icon="plan" topic="plan" right={<span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{topOfLabel(steps.length)}</span>}>{GM_PLAN_VIEW_COPY.yourPlan}</SectionTitle>
      <div className="glass-surface flex flex-col p-1">
        {head.map((step, i) => (
          <PlanRow key={step.key} step={step} index={i} body={bodyFor(step)} preview={previewFor?.(step)} divider={i < head.length - 1 || open} />
        ))}
        {rest.length > 0 ? (
          <Collapse open={open}>
            <div className="flex flex-col">
              {rest.map((step, i) => (
                <PlanRow key={step.key} step={step} index={head.length + i} body={bodyFor(step)} preview={previewFor?.(step)} divider={i < rest.length - 1} />
              ))}
            </div>
          </Collapse>
        ) : null}
        {rest.length > 0 ? <SeeAllRow open={open} total={steps.length} noun="step" onToggle={() => setOpen((o) => !o)} testId="gm-plan-list-expand" /> : null}
      </div>
    </section>
  );
}

/** Any GM Plan list: the first 3 rows, then a "See all N" row that expands the rest in place. */
export function CappedList({ items, noun, testId }: { items: readonly ReactNode[]; noun: string; testId: string }) {
  const [open, setOpen] = useState(false);
  const { head, rest } = capList(items);
  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      {head}
      {rest.length > 0 ? (
        <Collapse open={open}>
          <div className="flex flex-col gap-3">{rest}</div>
        </Collapse>
      ) : null}
      {rest.length > 0 ? (
        <div className="glass-surface">
          <SeeAllRow open={open} total={items.length} noun={noun} onToggle={() => setOpen((o) => !o)} testId={`${testId}-expand`} />
        </div>
      ) : null}
    </div>
  );
}
