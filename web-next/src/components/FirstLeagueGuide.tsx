"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/Button";
import { TabGlyph } from "@/components/TabGlyph";
import { ValueChip } from "@/components/ui/ExpandHeader";
import { ExpandRow } from "@/components/ui/ExpandRow";
import { useAuth } from "@/context/AuthContext";
import { trackFeatureUse } from "@/lib/analytics";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import {
  DEFAULT_OPEN_STEP,
  GUIDE_COPY,
  GUIDE_EVENTS,
  GUIDE_STEPS,
  type GuidePlatform,
  type GuideSource,
  type GuideStep,
  type GuideStepKey,
} from "@/lib/firstLeagueGuide";
import { PRACTICE_WEB_PATH } from "@/lib/onboardingFlow";
import type { TabIconName } from "@/lib/tabIcons";

const STEP_ICONS: Record<GuideStepKey, TabIconName> = {
  place: "leagues",
  redraft: "roster",
  create: "build",
  people: "team",
  connect: "hub",
};

const track = (event: string, step?: string) =>
  trackFeatureUse(event, { dedupe: false, props: step ? { step } : undefined });

function SourceLinks({ links }: { links: readonly GuideSource[] }) {
  if (!links.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {links.map((l) => (
        <li key={l.url} className="flex flex-col">
          <a href={l.url} target="_blank" rel="noopener noreferrer" className="break-words text-sm font-bold" style={{ color: "var(--color-accent)" }}>
            {l.label}
          </a>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{GUIDE_COPY.linkNote}</span>
        </li>
      ))}
    </ul>
  );
}

function Paragraphs({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((p) => (
        <p key={p} className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{p}</p>
      ))}
    </>
  );
}

function PlatformPicker({ step }: { step: GuideStep }) {
  const choices = step.platforms ?? [];
  const [active, setActive] = useState<GuidePlatform>(choices[0].key);
  const current = choices.find((c) => c.key === active) ?? choices[0];
  return (
    <>
      <div role="tablist" aria-label="Where to play" className="guide-platforms">
        {choices.map((c) => (
          <button key={c.key} type="button" role="tab" aria-selected={c.key === active} onClick={() => setActive(c.key)} className="guide-platform text-sm" data-testid={`guide-platform-${c.key}`}>
            <span className="guide-platform-mark" aria-hidden="true">{c.name.charAt(0)}</span>
            {c.name}
          </button>
        ))}
      </div>
      <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{current.text}</p>
      <SourceLinks links={current.links} />
    </>
  );
}

function StepBody({ step }: { step: GuideStep }) {
  return (
    <>
      {step.platforms ? <PlatformPicker step={step} /> : null}
      <Paragraphs items={step.paragraphs} />
      {step.defaults ? (
        <>
          <dl className="m-0 flex flex-col rounded-xl px-3" style={{ border: "1px solid var(--color-border)" }} data-testid="guide-defaults">
            {step.defaults.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-3 py-2 [&+div]:border-t [&+div]:border-[var(--color-border)]">
                <dt className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{d.label}</dt>
                <dd className="m-0 min-w-0"><ValueChip>{d.value}</ValueChip></dd>
              </div>
            ))}
          </dl>
          {step.defaultsNote ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{step.defaultsNote}</p> : null}
        </>
      ) : null}
      <SourceLinks links={step.links} />
    </>
  );
}

function GuideStepCard({ step, index }: { step: GuideStep; index: number }) {
  const [open, setOpen] = useState(step.key === DEFAULT_OPEN_STEP);
  return (
    <ExpandRow
      id={`guide-step-${step.key}`}
      testId={`guide-step-${step.key}`}
      className="onboarding-glass guide-step"
      leading={<span className="guide-badge" aria-hidden="true" data-open={open}>{index + 1}</span>}
      value={<TabGlyph name={STEP_ICONS[step.key]} size={16} />}
      title={step.title}
      caption={step.summary}
      label={step.title}
      defaultOpen={open}
      onToggle={(next) => {
        setOpen(next);
        if (next) track(GUIDE_EVENTS.stepOpened, step.key);
      }}
    >
      <StepBody step={step} />
    </ExpandRow>
  );
}

/** "Start your first league": five tap-to-expand steps built from lib/firstLeagueGuide.ts (shared with the app). */
export function FirstLeagueGuide() {
  // Signed in, the app shell already has the brand and the account: the guide's own bar and Sign in button would be a second header.
  const { session } = useAuth();
  useEffect(() => {
    track(GUIDE_EVENTS.viewed);
  }, []);

  return (
    <div className="flex flex-col gap-4" data-testid="first-league-guide">
      {session ? null : (
        <div className="flex items-center justify-between gap-3" data-testid="guide-signed-out-bar">
          <Link href="/" className="text-body font-bold" style={{ color: "var(--color-text-primary)" }}>FantasyDesk</Link>
          <Link href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()} className="onboarding-signin inline-flex items-center" data-testid="guide-signin">
            {GUIDE_COPY.signIn}
          </Link>
        </div>
      )}
      <div className="guide-hero flex flex-col gap-2">
        <p className="m-0 text-xs font-bold " style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.eyebrow}</p>
        <h1 style={{ font: "var(--font-page-title)" }}>{GUIDE_COPY.title}</h1>
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{GUIDE_COPY.intro}</p>
      </div>

      <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="guide-steps">
        {GUIDE_STEPS.map((s, i) => (
          <GuideStepCard key={s.key} step={s} index={i} />
        ))}
      </ul>

      <section className="onboarding-glass flex flex-col gap-3 p-4" aria-label={GUIDE_COPY.connectEyebrow}>
        <p className="m-0 text-xs font-bold " style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.connectEyebrow}</p>
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{GUIDE_COPY.connectBody}</p>
        <ButtonLink href="/connect-league" variant="primary" fullWidth onClick={() => track(GUIDE_EVENTS.connectClicked)} data-testid="guide-connect">
          {GUIDE_COPY.connectCta}
        </ButtonLink>
        <ButtonLink href={PRACTICE_WEB_PATH} variant="secondary" fullWidth onClick={() => track(GUIDE_EVENTS.practiceClicked)} data-testid="guide-practice">
          {GUIDE_COPY.practiceCta}
        </ButtonLink>
        <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{GUIDE_COPY.practiceNote}</p>
      </section>
    </div>
  );
}
