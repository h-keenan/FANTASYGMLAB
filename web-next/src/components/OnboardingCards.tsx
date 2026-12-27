"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button, ButtonLink } from "@/components/Button";
import "@/components/desk/desk.css";
import { OnboardingPlans } from "@/components/OnboardingPlans";
import { ConnectModeTabs } from "@/components/ConnectModeTabs";
import { DeskPreview } from "@/components/ui/DeskPreview";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { usePortalRoot } from "@/components/OnboardingShell";
import { defaultDeskLayout, editableSections, toggleSection, type DeskLayout } from "@/lib/deskSections";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { teamLogoUrl } from "@/lib/avatarFallback";
import { readFavoriteTeam, writeFavoriteTeam } from "@/lib/favoriteTeam";
import { trackFeatureUse } from "@/lib/analytics";
import { trackOnboarding, trackOnboardingStepViewed } from "@/lib/onboardingAnalytics";
import { noteSimStartSource } from "@/lib/simAnalytics";
import { DEVICE_PROGRESS_ID, markOnboardingStepCompleted } from "@/lib/onboardingProgress";
import {
  BACK_LABEL,
  CONNECT_LATER_LABEL,
  GAME_CTA,
  GAME_HAVE_LEAGUE,
  GAME_PLAYS,
  GAME_RULE,
  PENDING_DESK_LAYOUT_KEY,
  teamNickname,
  CONNECT_CTA,
  FINISH_LABEL,
  LEVEL_CHOICES,
  NEXT_LABEL,
  NO_LEAGUE_PRACTICE_LABEL,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  PRE_LEVEL_STEPS,
  PRACTICE_WEB_PATH,
  SKIP_LABEL,
  WELCOME_CTA,
  HAVE_ACCOUNT_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  findTeam,
  levelForPath,
  stepAnchor,
  stepIndexFor,
  stepsForPath,
  type OnboardingPath,
  type OnboardingStepKey,
} from "@/lib/onboardingFlow";

const SWIPE_THRESHOLD_PX = 50;

function TeamLogo({ code }: { code: string }) {
  const [failed, setFailed] = useState(false);
  const url = teamLogoUrl(code);
  if (!url || failed) {
    return (
      <span className="onboarding-team-fallback" aria-hidden="true">
        {code}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={34} height={34} loading="lazy" onError={() => setFailed(true)} />
  );
}

/** One row of a plain onboarding list: optional lead (position tag), title, one line of body, optional trailing text. */
function ListItem({ lead, title, body }: { lead?: string; title: string; body: string }) {
  return (
    <li className="ob-row">
      {lead ? <span className="ob-row-lead">{lead}</span> : null}
      <span className="ob-row-text">
        <span className="ob-row-title">{title}</span>
        <span className="ob-row-body">{body}</span>
      </span>
    </li>
  );
}

/**
 * Swipeable-card signup onboarding. One question, then either the teaching cards (new to fantasy: pick a team, roles,
 * how it works, practice season, real league) or the connect card (plays in a league). Steps and copy come from
 * lib/onboardingFlow.ts, byte-identical on mobile. The first card has nothing at the top: a large visual, a headline, a line,
 * "Get started" and, when `onSignIn` is given, a plain "I already have an account" link. Every later card has a plain Skip
 * text link in the top bar, so nothing is ever a trap. Portaled to <body> like the old carousel.
 *
 * `connectSlot` is the real connect form (the landing island owns its league-chosen handler); without it the connect
 * card shows the same tabs and a button that finishes the intro and scrolls to the form.
 */
export function OnboardingCards({
  onDone,
  onSignIn,
  connectSlot,
}: {
  onDone: () => void;
  onSignIn?: () => void;
  connectSlot?: ReactNode;
}) {
  const portalRoot = usePortalRoot();
  const { setLevel: saveExperienceLevel } = useExperienceLevel();
  const [path, setPath] = useState<OnboardingPath | null>(null);
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<"next" | "back">("next");
  // Rendered only after the page is interactive (never in the static HTML), so reading storage up front is safe.
  const [team, setTeam] = useState<string | null>(() => readFavoriteTeam());
  const [deskLayout, setDeskLayout] = useState<DeskLayout>(defaultDeskLayout);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const steps = stepsForPath(path);
  const key: OnboardingStepKey = steps[Math.min(step, steps.length - 1)];
  const isLast = step >= steps.length - 1;

  useEffect(() => {
    trackOnboardingStepViewed(key, stepIndexFor(path, key));
  }, [key, path]);

  const go = (to: number) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, to));
    if (clamped === step) return;
    if (clamped < step) trackOnboarding("back", { step: key, step_index: step });
    setDirection(clamped > step ? "next" : "back");
    setStep(clamped);
  };

  const pickPath = (value: OnboardingPath) => {
    setPath(value);
    trackOnboarding("experience_selected", { experience: bucketForPath(value) });
    trackOnboarding("path_selected", { step: "level", step_index: PRE_LEVEL_STEPS.indexOf("level"), experience: bucketForPath(value) });
  };

  const next = () => {
    if (key === "level") {
      if (!path) return;
      trackOnboarding("completed", { step: "level", step_index: PRE_LEVEL_STEPS.indexOf("level"), experience: bucketForPath(path) });
      // Saved through ExperienceLevelContext so the answer applies right away. Best effort: a failed write never blocks.
      void Promise.resolve(saveExperienceLevel(levelForPath(path))).catch(() => undefined);
    }
    if (key === "desk") {
      // The account may not exist yet (it is made at the connect step), so the choice waits on this device until The Desk first loads.
      try {
        window.localStorage.setItem(PENDING_DESK_LAYOUT_KEY, JSON.stringify({ ...deskLayout, updated_at: Date.now() }));
      } catch {
        /* storage blocked: the default Desk applies */
      }
    }
    if (isLast) {
      finish();
      return;
    }
    go(step + 1);
  };

  const finish = () => {
    trackFeatureUse("onboarding_completed", { props: path ? { experience: bucketForPath(path) } : undefined });
    onDone();
  };

  const skip = () => {
    trackOnboarding("skipped", { step: key, step_index: stepIndexFor(path, key) });
    // One tap out. The level stays unanswered (beginner-lite help), never "veteran".
    onDone();
  };

  const pickTeam = (code: string) => {
    setTeam(code);
    writeFavoriteTeam(code);
    trackOnboarding("team_selected", { step: "team", step_index: stepIndexFor(path, "team") });
  };

  const startPractice = () => {
    trackOnboarding("practice_started", { step: "game", step_index: stepIndexFor(path, "game") });
    noteSimStartSource("onboarding_practice");
    // The link leaves the page, so mark the intro seen here; it must not replay on return.
    markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
  };

  const onTouchEnd = (clientX: number, clientY: number) => {
    const start = touchStartX.current;
    const startY = touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (start === null) return;
    const dx = clientX - start;
    if (startY !== null && Math.abs(clientY - startY) > Math.abs(dx)) return;
    if (dx <= -SWIPE_THRESHOLD_PX && !isLast && (key !== "level" || path)) go(step + 1);
    else if (dx >= SWIPE_THRESHOLD_PX) go(step - 1);
  };

  if (!portalRoot) return null;

  const card = ONBOARDING_CARDS[key];
  const primaryLabel = key === "welcome" ? WELCOME_CTA : key === "team" ? continueWithTeamLabel(team) : key === "level" ? "Continue" : key === "desk" ? "Continue" : isLast ? FINISH_LABEL : NEXT_LABEL;
  const connectCard = key === "connect";
  const welcome = key === "welcome";

  return createPortal(
    <div className="onboarding-shell" role="region" aria-label="Welcome tour">
      <div
        className={`onboarding-content${welcome ? " onboarding-content--hero" : ""}`}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => onTouchEnd(e.changedTouches[0]?.clientX ?? 0, e.changedTouches[0]?.clientY ?? 0)}
      >
        {welcome ? null : (
          <>
            <div className="onboarding-topbar">
              <span className="onboarding-anchor">{stepAnchor(step, path ? steps.length : null)}</span>
              <button type="button" onClick={skip} className="onboarding-skip">
                {SKIP_LABEL}
              </button>
            </div>
            <div className="onboarding-dots" aria-hidden="true" style={path ? undefined : { visibility: "hidden" }}>
              {steps.map((s, i) => (
                <span key={s} className={`onboarding-dot${i <= step ? " onboarding-dot--active" : ""}`} />
              ))}
            </div>
          </>
        )}

        <div className="onboarding-scroll">
          {welcome ? (
            <div key={key} className="onboarding-welcome" data-step={key}>
              <DeskPreview />
              <div className="onboarding-welcome-copy">
                <h1 className="onboarding-headline">{card.title}</h1>
                <p className="onboarding-body">{card.body}</p>
              </div>
            </div>
          ) : (
          <div key={key} className={`onboarding-section onboarding-slide onboarding-slide--${direction}`} data-step={key}>
            <h1 className="onboarding-headline onboarding-headline--sm">{card.title}</h1>
            <p className="onboarding-body">{card.body}</p>
            {key === "plans" ? (
              <OnboardingPlans
                onContinue={() => go(step + 1)}
                onLeave={() => {
                  // The link leaves the page for checkout; mark the intro seen so it does not replay on return.
                  markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
                }}
              />
            ) : null}

            {key === "level" ? (
              <div className="ob-list" role="radiogroup" aria-label={card.title}>
                {LEVEL_CHOICES.map((choice) => (
                  <button
                    key={choice.path}
                    type="button"
                    role="radio"
                    aria-checked={path === choice.path}
                    onClick={() => pickPath(choice.path)}
                    className="ob-row"
                  >
                    <span className="ob-row-text">
                      <span className="ob-row-title">{choice.title}</span>
                      <span className="ob-row-body">{choice.body}</span>
                    </span>
                    <span className="ob-radio" data-on={path === choice.path ? "true" : "false"} aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : null}

            {key === "team" ? (
              <>
                <div className="onboarding-team-grid" role="group" aria-label="NFL teams">
                  {NFL_TEAMS.map((t) => (
                    <button
                      key={t.code}
                      type="button"
                      aria-label={t.name}
                      aria-pressed={team === t.code}
                      onClick={() => pickTeam(t.code)}
                      className={`onboarding-team${team === t.code ? " onboarding-team--selected" : ""}`}
                    >
                      <TeamLogo code={t.code} />
                      <span>{teamNickname(t)}</span>
                    </button>
                  ))}
                </div>
                {findTeam(team) ? (
                  <div className="ob-list" data-testid="onboarding-team-confirm">
                    <PhotoRow last leading={<TeamLogo code={findTeam(team)!.code} />} title={findTeam(team)!.name} sub="Your starting team" />
                  </div>
                ) : null}
              </>
            ) : null}

            {key === "game" ? (
              <>
                <ul className="ob-list" data-testid="onboarding-game">
                  {GAME_PLAYS.map((p) => (
                    <li key={p.initials} className="ob-row">
                      <span className="ob-row-lead" aria-hidden="true">
                        {p.initials}
                      </span>
                      <span className="ob-row-text">
                        <span className="ob-row-title">{p.title}</span>
                      </span>
                      <span className="ob-row-end ob-positive">{p.points}</span>
                    </li>
                  ))}
                </ul>
                <p className="onboarding-body">{GAME_RULE}</p>
                <ButtonLink href={PRACTICE_WEB_PATH} variant="primary" fullWidth onClick={startPractice} data-testid="onboarding-practice-cta">
                  {GAME_CTA}
                </ButtonLink>
                <button type="button" onClick={() => go(step + 1)} className="onboarding-link" data-testid="onboarding-have-league">
                  {GAME_HAVE_LEAGUE}
                </button>
              </>
            ) : null}

            {key === "desk" ? (
              <ul className="ob-list" data-testid="onboarding-desk">
                {editableSections(deskLayout).map((section) => (
                  <li key={section.id} className="ob-row">
                    <label className="ob-row-text" style={{ flexDirection: "row", alignItems: "center", gap: "0.75rem" }}>
                      <span className="ob-row-title" style={{ flex: "1 1 auto" }}>
                        {section.title}
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        className="desk-switch"
                        checked={section.on}
                        aria-label={section.title}
                        onChange={(e) => setDeskLayout((l) => toggleSection(l, section.id, e.target.checked, Date.now()))}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}

            {connectCard ? (
              <div className="onboarding-connect">
                <ConnectModeTabs>
                  {connectSlot ?? (
                    <Button variant="primary" fullWidth onClick={finish}>
                      {CONNECT_CTA}
                    </Button>
                  )}
                </ConnectModeTabs>
                <ButtonLink
                  href={PRACTICE_WEB_PATH}
                  variant="secondary"
                  fullWidth
                  onClick={startPractice}
                  data-testid="onboarding-connect-practice"
                  className="onboarding-no-league"
                >
                  {NO_LEAGUE_PRACTICE_LABEL}
                </ButtonLink>
<button type="button" onClick={skip} className="onboarding-link" data-testid="onboarding-connect-later">
                  {CONNECT_LATER_LABEL}
                </button>
              </div>
            ) : null}
          </div>
          )}
        </div>

        <div className={`onboarding-footer${welcome ? " onboarding-footer--welcome" : ""}`}>
          {welcome ? (
            <>
              <Button onClick={next} fullWidth>
                {primaryLabel}
              </Button>
              {onSignIn ? (
                <button type="button" onClick={onSignIn} className="onboarding-link">
                  {HAVE_ACCOUNT_LABEL}
                </button>
              ) : null}
            </>
          ) : (
            <>
              {step > 0 ? (
                <button type="button" onClick={() => go(step - 1)} className="onboarding-back">
                  {BACK_LABEL}
                </button>
              ) : null}
              {connectCard || key === "plans" || key === "game" ? null : (
                <Button onClick={next} disabled={key === "level" && !path} className="flex-1" style={{ alignSelf: "auto" }}>
                  {primaryLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    portalRoot,
  );
}
