"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ButtonLink, Button } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { trackUse } from "@/lib/analytics";
import {
  DEFAULT_GUIDE_PLATFORM,
  GUIDE_CONTENT,
  GUIDE_COPY,
  GUIDE_FEATURE,
  GUIDE_PLATFORMS,
  GUIDE_PLATFORM_CLICKED_ACTION,
  GUIDE_VIEWED_ACTION,
  INVITE_MESSAGE,
  RECOMMENDED_SETTINGS,
  isGuidePlatform,
  type GuidePlatform,
} from "@/lib/firstLeagueGuide";
import { Icon } from "@/components/ui/Icon";

const OPTIONS = GUIDE_PLATFORMS.map((p) => ({ label: GUIDE_CONTENT[p].name, value: p }));

/** "Start your first league": platform picker, cited steps, suggested settings, invite message, connect action. */
export function FirstLeagueGuide() {
  const [platform, setPlatform] = useState<GuidePlatform>(DEFAULT_GUIDE_PLATFORM);
  const [copied, setCopied] = useState(false);
  const content = GUIDE_CONTENT[platform];

  useEffect(() => {
    trackUse(GUIDE_FEATURE, GUIDE_VIEWED_ACTION);
  }, []);

  const pick = (value: string) => {
    if (!isGuidePlatform(value)) return;
    setPlatform(value);
    trackUse(GUIDE_FEATURE, GUIDE_PLATFORM_CLICKED_ACTION, { props: { platform: value } });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(INVITE_MESSAGE);
      setCopied(true);
    } catch {
      // clipboard blocked: the message stays visible to select by hand
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="first-league-guide">
      <div className="flex flex-col gap-2">
        <Link href="/" className="text-xs font-bold uppercase inline-flex items-center gap-1 self-start min-h-[var(--touch-target-min)]" style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}>
          <Icon name="arrow-left" size="sm" /> FantasyDesk
        </Link>
        <p className="text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.eyebrow}</p>
        <h1 style={{ font: "var(--font-page-title)" }}>{GUIDE_COPY.title}</h1>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{GUIDE_COPY.intro}</p>
      </div>

      <section className="onboarding-glass flex flex-col gap-2 p-4" aria-label={GUIDE_COPY.pickerLabel}>
        <p className="text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.pickerLabel}</p>
        <PillRow options={OPTIONS} active={platform} onSelect={pick} variant="fill" ariaLabel={GUIDE_COPY.pickerLabel} />
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{content.summary}</p>
      </section>

      <ol className="flex flex-col gap-3" aria-label={GUIDE_COPY.stepsHeading} data-testid="guide-steps">
        {content.steps.map((s, i) => (
          <li key={`${platform}-${s.title}`} className="onboarding-glass onboarding-point" style={{ alignItems: "flex-start" }}>
            <span className="onboarding-tag" aria-hidden="true">{i + 1}</span>
            <div className="flex flex-col gap-1">
              <div className="onboarding-row-title">{s.title}</div>
              <div className="onboarding-row-body">{s.body}</div>
              <a href={s.source.url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold" style={{ color: "var(--color-accent)" }}>
                {GUIDE_COPY.sourceLead} {s.source.label}
              </a>
            </div>
          </li>
        ))}
      </ol>
      {content.note ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{content.note}</p> : null}

      <section className="onboarding-glass flex flex-col gap-2 p-4" aria-label={GUIDE_COPY.settingsTitle} data-testid="guide-settings">
        <p className="text-xs font-bold uppercase" style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>{GUIDE_COPY.settingsEyebrow}</p>
        <h2 style={{ font: "var(--type-section-title)" }}>{GUIDE_COPY.settingsTitle}</h2>
        <dl className="flex flex-col gap-2">
          {RECOMMENDED_SETTINGS.map((s) => (
            <div key={s.label} className="flex flex-col gap-0.5">
              <div className="flex justify-between gap-3">
                <dt className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{s.label}</dt>
                <dd className="text-sm font-bold">{s.value}</dd>
              </div>
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{s.why}</p>
            </div>
          ))}
        </dl>
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{GUIDE_COPY.settingsNote}</p>
      </section>

      <section className="onboarding-glass flex flex-col gap-2 p-4" aria-label={GUIDE_COPY.inviteTitle}>
        <h2 style={{ font: "var(--type-section-title)" }}>{GUIDE_COPY.inviteTitle}</h2>
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>{GUIDE_COPY.inviteIntro}</p>
        <p className="text-sm" data-testid="guide-invite-message">{INVITE_MESSAGE}</p>
        <Button variant="secondary" fullWidth onClick={copy} data-testid="guide-copy">
          {copied ? GUIDE_COPY.copiedLabel : GUIDE_COPY.copyLabel}
        </Button>
      </section>

      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        <strong>{GUIDE_COPY.safetyTitle}.</strong> {GUIDE_COPY.safetyBody}
      </p>

      <section className="onboarding-glass flex flex-col gap-2 p-4" aria-label={GUIDE_COPY.connectTitle}>
        <h2 style={{ font: "var(--type-section-title)" }}>{GUIDE_COPY.connectTitle}</h2>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{GUIDE_COPY.connectBody}</p>
        <ButtonLink href="/connect-league" variant="primary" fullWidth data-testid="guide-connect">
          {GUIDE_COPY.connectCta}
        </ButtonLink>
      </section>
    </div>
  );
}
