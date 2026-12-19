"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { ExpandRow, ExpandRowGroup } from "@/components/ui/ExpandRow";
import { trackFeatureUse } from "@/lib/analytics";
import {
  DEFAULT_OPEN_STEP,
  GUIDE_COPY,
  GUIDE_EVENTS,
  GUIDE_STEPS,
  displayUrl,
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
          <span className="break-all text-xs" style={{ color: "var(--color-text-muted)" }}>{displayUrl(l.url)}</span>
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
      <PillRow options={choices.map((c) => ({ label: c.name, value: c.key }))} active={active} onSelect={(v) => setActive(v as GuidePlatform)} variant="fill" ariaLabel="Where to play" />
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
              <div key={d.label} className="flex justify-between gap-3 py-2 [&+div]:border-t [&+div]:border-[var(--color-border)]">
                <dt className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{d.label}</dt>
                <dd className="m-0 break-words text-right text-sm font-bold">{d.value}</dd>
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

/** "Start your first league": five tap-to-expand steps built from lib/firstLeagueGuide.ts (shared with the app). */
export function FirstLeagueGuide() {
  useEffect(() => {
    track(GUIDE_EVENTS.viewed);
  }, []);

  return (
    <div className="flex flex-col gap-4" data-testid="first-league-guide">
      <div className="flex items-center justify-between gap-3">
        <Link href="/" className="text-body font-bold" style={{ color: "var(--color-text-primary)" }}>FantasyDesk</Link>
        <Link href="/#get-started" className="onboarding-signin inline-flex items-center" data-testid="guide-signin">
          {GUIDE_COPY.signIn}
        </Link>
      </div>
      <div className="flex flex-col gap-2">
        <p className="m-0 text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.eyebrow}</p>
        <h1 style={{ font: "var(--font-page-title)" }}>{GUIDE_COPY.title}</h1>
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{GUIDE_COPY.intro}</p>
      </div>

      <ExpandRowGroup accent="var(--color-accent)" testId="guide-steps">
        {GUIDE_STEPS.map((s) => (
          <ExpandRow
            key={s.key}
            id={`guide-step-${s.key}`}
            testId={`guide-step-${s.key}`}
            icon={STEP_ICONS[s.key]}
            title={s.title}
            caption={s.summary}
            label={s.title}
            defaultOpen={s.key === DEFAULT_OPEN_STEP}
            onToggle={(open) => open && track(GUIDE_EVENTS.stepOpened, s.key)}
          >
            <StepBody step={s} />
          </ExpandRow>
        ))}
      </ExpandRowGroup>

      <section className="onboarding-glass flex flex-col gap-3 p-4" aria-label={GUIDE_COPY.connectEyebrow}>
        <p className="m-0 text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.connectEyebrow}</p>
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
