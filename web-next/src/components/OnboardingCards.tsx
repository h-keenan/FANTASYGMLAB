"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button, ButtonLink } from "@/components/Button";
import { GUIDE_CARD_CTA, GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";
import { OnboardingPlans } from "@/components/OnboardingPlans";
import { ConnectModeTabs } from "@/components/ConnectModeTabs";
import { NavDestinationGlyph } from "@/components/NavDestinationGlyph";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { usePortalRoot } from "@/components/OnboardingShell";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { teamLogoUrl } from "@/lib/avatarFallback";
import { readFavoriteTeam, writeFavoriteTeam } from "@/lib/favoriteTeam";
import { trackFeatureUse } from "@/lib/analytics";
import { trackOnboarding, trackOnboardingStepViewed } from "@/lib/onboardingAnalytics";
import { noteSimStartSource } from "@/lib/simAnalytics";
import { DEVICE_PROGRESS_ID, markOnboardingStepCompleted } from "@/lib/onboardingProgress";
import {
  BACK_LABEL,
  CONNECT_CTA,
  FINISH_LABEL,
  HOW_POINTS,
  LANDING_VISUAL_ALT,
  LEVEL_CHOICES,
  NEXT_LABEL,
  NO_LEAGUE_PRACTICE_LABEL,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  ONBOARDING_VISUALS,
  PRE_LEVEL_STEPS,
  PLAY_LABEL,
  SIM_LABEL,
  PRACTICE_POINTS,
  PRACTICE_WEB_PATH,
  ROLES,
  SIGN_IN_LABEL,
  SKIP_LABEL,
  SPORT_CHOICES,
  SPORT_SOON_LABEL,
  WELCOME_POINTS,
  bucketForPath,
  continueWithTeamLabel,
  findTeam,
  levelForPath,
  rolesBody,
  stepAnchor,
  stepIndexFor,
  stepsForPath,
  type LevelChoiceIcon,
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

function ChoiceIcon({ icon }: { icon: LevelChoiceIcon }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  return icon === "sprout" ? (
    <svg {...common}>
      <path d="M12 21v-9" />
      <path d="M12 12c0-4 2.5-6.5 7-6.5 0 4-2.5 6.5-7 6.5Z" />
      <path d="M12 14.5c0-3-2-5-6-5 0 3 2 5 6 5Z" />
    </svg>
  ) : (
    <svg {...common}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <path d="M16 4.9a3.2 3.2 0 0 1 0 6.2M18 14.8c2 .7 3.5 2.4 3.5 5.2" />
    </svg>
  );
}

function PointRow({ title, body, mark }: { title: string; body: string; mark: string }) {
  return (
    <div className="onboarding-glass onboarding-point">
      <span className="onboarding-tag" aria-hidden="true">
        {mark}
      </span>
      <div>
        <div className="onboarding-row-title">{title}</div>
        <div className="onboarding-row-body">{body}</div>
      </div>
    </div>
  );
}

/**
 * Swipeable-card signup onboarding. One question, then either the teaching cards (new to fantasy: pick a team, roles,
 * how it works, practice season, real league) or the connect card (plays in a league). Steps and copy come from
 * lib/onboardingFlow.ts, byte-identical on mobile. Sign in (when `onSignIn` is given) and Skip are pinned in the top
 * bar of EVERY card, so neither is ever below the fold. Portaled to <body> like the old carousel.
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
    trackOnboarding("practice_started", { step: "practice", step_index: stepIndexFor(path, "practice") });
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
  const primaryLabel = key === "team" ? continueWithTeamLabel(team) : key === "level" ? "Continue" : isLast ? FINISH_LABEL : NEXT_LABEL;
  const connectCard = key === "connect";

  return createPortal(
    <div className="onboarding-shell" role="region" aria-label="Welcome tour">
      <div className="onboarding-aurora" aria-hidden="true" />
      <div className="onboarding-field" aria-hidden="true" />
      <div className="onboarding-sweep" aria-hidden="true" />
      <div
        className="onboarding-content"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => onTouchEnd(e.changedTouches[0]?.clientX ?? 0, e.changedTouches[0]?.clientY ?? 0)}
      >
        <div className="onboarding-topbar">
          <span className="onboarding-anchor">{stepAnchor(step, steps.length)}</span>
          <div className="onboarding-top-actions">
            {onSignIn ? (
              <button type="button" onClick={onSignIn} className="onboarding-signin">
                {SIGN_IN_LABEL}
              </button>
            ) : null}
            <button type="button" onClick={skip} className="onboarding-skip">
              {SKIP_LABEL}
            </button>
          </div>
        </div>

        <div className="onboarding-dots" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s} className={`onboarding-dot${i <= step ? " onboarding-dot--active" : ""}`} />
          ))}
        </div>

        <div className="onboarding-scroll">
          <div key={key} className={`onboarding-section onboarding-slide onboarding-slide--${direction}`} data-step={key}>
            <h1 className="onboarding-headline onboarding-headline--sm">{card.title}</h1>
            <p className="onboarding-body">{key === "roles" ? rolesBody(team) : card.body}</p>
            {ONBOARDING_VISUALS[key] ? (
              <div className="onboarding-visual">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/landing/${ONBOARDING_VISUALS[key]}.webp`} alt={LANDING_VISUAL_ALT[ONBOARDING_VISUALS[key]!]} width={150} height={308} loading="lazy" />
              </div>
            ) : null}

            {key === "welcome" ? (
              <div className="onboarding-cards">
                {WELCOME_POINTS.map((p, i) => (
                  <PointRow key={p.title} mark={String(i + 1)} title={p.title} body={p.body} />
                ))}
              </div>
            ) : null}

            {key === "sports" ? (
              <div className="onboarding-cards" role="group" aria-label="Sports">
                {SPORT_CHOICES.map((sport) => (
                  <div
                    key={sport.key}
                    role={sport.live ? "checkbox" : undefined}
                    aria-checked={sport.live ? true : undefined}
                    aria-disabled={sport.live ? undefined : true}
                    aria-label={sport.live ? `${sport.title}, selected` : `${sport.title}, ${SPORT_SOON_LABEL}`}
                    className={`onboarding-glass onboarding-pick onboarding-pick--big${sport.live ? " onboarding-pick--selected onboarding-sport" : " onboarding-sport--soon"}`}
                  >
                    <span className="onboarding-pick-text">
                      <span className="onboarding-row-title">{sport.title}</span>
                      {sport.body ? <span className="onboarding-row-body">{sport.body}</span> : null}
                    </span>
                    {sport.live ? (
                      <span className="onboarding-sport-check" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3.5 8.5l3 3 6-7" />
                        </svg>
                      </span>
                    ) : (
                      <span className="onboarding-sport-soon-tag">{SPORT_SOON_LABEL}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}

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
              <div className="onboarding-cards" role="radiogroup" aria-label={card.title}>
                {LEVEL_CHOICES.map((choice) => (
                  <button
                    key={choice.path}
                    type="button"
                    role="radio"
                    aria-checked={path === choice.path}
                    onClick={() => pickPath(choice.path)}
                    className={`onboarding-glass onboarding-pick onboarding-pick--big${path === choice.path ? " onboarding-pick--selected" : ""}`}
                  >
                    <span className="onboarding-pick-icon">
                      <ChoiceIcon icon={choice.icon} />
                    </span>
                    <span className="onboarding-pick-text">
                      <span className="onboarding-row-title">{choice.title}</span>
                      <span className="onboarding-row-body">{choice.body}</span>
                    </span>
                    <span className="onboarding-radio" aria-hidden="true" />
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
                      <span>{t.code}</span>
                      {team === t.code ? (
                        <span className="onboarding-team-check" aria-hidden="true">
                          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3.5 8.5l3 3 6-7" />
                          </svg>
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
                {findTeam(team) ? (
                  <div className="onboarding-glass onboarding-team-confirm" data-testid="onboarding-team-confirm">
                    <PhotoRow
                      last
                      leading={<TeamLogo code={findTeam(team)!.code} />}
                      title={findTeam(team)!.name}
                      sub="Your starting team"
                    />
                  </div>
                ) : null}
              </>
            ) : null}

            {key === "roles" ? (
              <div className="onboarding-cards">
                {ROLES.map((r) => (
                  <PointRow key={r.tag} mark={r.tag} title={r.title} body={r.body} />
                ))}
              </div>
            ) : null}

            {key === "how" ? (
              <>
                <div className="onboarding-glass onboarding-how" data-testid="onboarding-how">
                  {HOW_POINTS.map((p, i) => (
                    <div key={p.title} className="onboarding-how-row">
                      <span className="onboarding-tag" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div>
                        <div className="onboarding-row-title">{p.title}</div>
                        <div className="onboarding-row-body">{p.body}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <ButtonLink href={PRACTICE_WEB_PATH} variant="secondary" fullWidth onClick={startPractice} data-testid="onboarding-how-practice">
                  {NO_LEAGUE_PRACTICE_LABEL}
                </ButtonLink>
              </>
            ) : null}

            {key === "practice" ? (
              <>
                <div className="onboarding-glass onboarding-game" data-testid="onboarding-game-card">
                  <div className="onboarding-game-head">
                    <span className="onboarding-pick-icon">
                      <NavDestinationGlyph name="fantasySim" size={24} />
                    </span>
                    <span className="onboarding-game-label">{SIM_LABEL}</span>
                  </div>
                  {PRACTICE_POINTS.map((p, i) => (
                    <div key={p.title} className="onboarding-how-row">
                      <span className="onboarding-tag" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div>
                        <div className="onboarding-row-title">{p.title}</div>
                        <div className="onboarding-row-body">{p.body}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <ButtonLink href={PRACTICE_WEB_PATH} variant="primary" fullWidth onClick={startPractice} data-testid="onboarding-practice-cta">
                  {PLAY_LABEL}
                </ButtonLink>
              </>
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
                <ButtonLink href={GUIDE_WEB_PATH} variant="ghost" fullWidth data-testid="onboarding-guide-link">
                  {GUIDE_CARD_CTA}
                </ButtonLink>
              </div>
            ) : null}
          </div>
        </div>

        <div className="onboarding-footer">
          {step > 0 ? (
            <button type="button" onClick={() => go(step - 1)} className="onboarding-back">
              {BACK_LABEL}
            </button>
          ) : null}
          {connectCard || key === "plans" ? null : (
            <Button onClick={next} disabled={key === "level" && !path} className="flex-1" style={{ alignSelf: "auto" }}>
              {primaryLabel}
            </Button>
          )}
        </div>
      </div>
    </div>,
    portalRoot,
  );
}
