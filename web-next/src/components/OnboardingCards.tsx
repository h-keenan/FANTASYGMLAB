"use client";

import { useFullScreenOverlay } from "@/lib/useFullScreenOverlay";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button, ButtonLink } from "@/components/Button";
import { GUIDE_CARD_CTA, GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";
import { OnboardingPlans } from "@/components/OnboardingPlans";
import { HowSample, StartSample, WelcomeSample } from "@/components/OnboardingSamples";
import { ModeChoice } from "@/components/friends/ModeChoice";
import { useFriendLeaguesOn } from "@/components/friends/useFriendLeaguesOn";
import { MODE_BODY, MODE_TITLE } from "@/lib/friendLeagues";
import { GlyphWell } from "@/components/friends/FriendGlyph";
import { ConnectModeTabs } from "@/components/ConnectModeTabs";
import { usePortalRoot } from "@/components/OnboardingShell";
import { RoundButton } from "@/components/ui/RoundButton";
import { StepProgress } from "@/components/ui/StepProgress";
import { FloatingFooter } from "@/components/ui/FloatingFooter";
import { PLAIN_COPY } from "@/lib/experienceCopy";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { TeamPicker } from "@/components/TeamPicker";
import { Icon } from "@/components/ui/Icon";
import { readFavoriteTeam, writeFavoriteTeam } from "@/lib/favoriteTeam";
import { trackFeatureUse } from "@/lib/analytics";
import { trackOnboarding, trackOnboardingStepViewed } from "@/lib/onboardingAnalytics";
import { noteSimStartSource } from "@/lib/simAnalytics";
import { DEVICE_PROGRESS_ID, clearOnboardingResume, markOnboardingStepCompleted, readOnboardingResume, writeOnboardingResume } from "@/lib/onboardingProgress";
import { parseResume, resumeIndex, serializeResume } from "@/lib/onboardingResume";
import {
  BACK_LABEL,
  CONNECT_CTA,
  FINISH_LABEL,
  LEVEL_CHOICES,
  NEXT_LABEL,
  NO_LEAGUE_PRACTICE_LABEL,
  ONBOARDING_CARDS,
  PRE_LEVEL_STEPS,
  PRACTICE_WEB_PATH,
  SKIP_LABEL,
  START_PRACTICE_LABEL,
  WELCOME_CTA,
  HAVE_ACCOUNT_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  levelForPath,
  progressFor,
  resumeStepAlias,
  stepAnchor,
  stepIndexFor,
  stepsForPath,
  type OnboardingPath,
  type OnboardingStepKey,
} from "@/lib/onboardingFlow";
import { useRadioGroup } from "@/lib/useRadioGroup";
import { useAnnounceChange } from "@/lib/useAnnounceChange";

const SWIPE_THRESHOLD_PX = 50;

/**
 * Swipeable-card signup onboarding. One question, then either the beginner cards (pick a team, how one game becomes points,
 * plans, where to start) or the advanced cards (plans, connect). Steps and copy come from lib/onboardingFlow.ts,
 * byte-identical on mobile. The first card is a sample lineup, a headline, a line, "Get started" and, when `onSignIn` is
 * given, a plain "I already have an account" link. Every card has a plain Skip in the top bar, so nothing is ever a trap.
 * Portaled to <body> like the old carousel.
 *
 * `connectSlot` is the real connect form (the landing island owns its league-chosen handler). Without it the page behind the
 * cards has the form, so the cards end there: no last card that only points at it.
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
  // Closed half-way and back: start at the card they left, with the level they answered (never asked twice). Read once, here:
  // these cards render only after the page is interactive, never in the static HTML. A card an older build saved that no
  // longer exists lands on the one that took its place (resumeStepAlias).
  const [resumed] = useState(() => parseResume(readOnboardingResume(DEVICE_PROGRESS_ID), stepsForPath, resumeStepAlias));
  const [path, setPath] = useState<OnboardingPath | null>(resumed?.path ?? null);
  const levelRadios = useRadioGroup(LEVEL_CHOICES.findIndex((c) => c.path === path));
  const cardsFor = (p: OnboardingPath | null) => (connectSlot ? stepsForPath(p) : stepsForPath(p).filter((s) => s !== "connect"));
  const [step, setStep] = useState(() => (resumed ? Math.min(resumeIndex(resumed, stepsForPath), cardsFor(resumed.path).length - 1) : 0));
  const [direction, setDirection] = useState<"next" | "back">("next");
  // Rendered only after the page is interactive (never in the static HTML), so reading storage up front is safe.
  const [team, setTeam] = useState<string | null>(() => readFavoriteTeam());
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const steps = cardsFor(path);
  const key: OnboardingStepKey = steps[Math.min(step, steps.length - 1)];
  const isLast = step >= steps.length - 1;
  const progress = progressFor(path, steps, Math.min(step, steps.length - 1));
  // Friends leagues: only when the Fantasy Sim lobbies answer that they are on (the read the Sim home uses). Anything else (off, slow, failed, signed
  // out) leaves the start card exactly as it was. The start step keeps what it first showed: an answer that arrives later never swaps the
  // card under the person (the read starts on the first step, so a normal answer is long in by then).
  const friends = useFriendLeaguesOn(key !== "welcome");
  const friendsOn = friends.status === "on";
  const [modeAtEntry, setModeAtEntry] = useState<{ key: OnboardingStepKey; on: boolean }>({ key, on: friendsOn });
  if (modeAtEntry.key !== key) setModeAtEntry({ key, on: friendsOn });
  const modeCard = key === "start" && (modeAtEntry.key === key ? modeAtEntry.on : friendsOn);
  // Moving to another card changes the heading but focus stays on the button: say which card it is (the first card is not announced).
  useAnnounceChange(`${stepAnchor(progress.value - 1, progress.total)}: ${modeCard ? MODE_TITLE : ONBOARDING_CARDS[key].title}`);

  useEffect(() => {
    trackOnboardingStepViewed(key, stepIndexFor(path, key));
  }, [key, path]);

  // Remember the card and the answer, so closing the page half-way does not start over.
  useEffect(() => {
    if (key !== "welcome") writeOnboardingResume(DEVICE_PROGRESS_ID, serializeResume(path, key));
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
      // Saved through ExperienceLevelContext so the answer applies right away. A failed save never blocks: the choice stays
      // applied and is kept for this account until it is saved (setup option).
      void Promise.resolve(saveExperienceLevel(levelForPath(path), { setup: true })).catch(() => undefined);
    }
    if (isLast) {
      finish();
      return;
    }
    go(step + 1);
  };

  const finish = () => {
    clearOnboardingResume(DEVICE_PROGRESS_ID);
    trackFeatureUse("onboarding_completed", { props: path ? { experience: bucketForPath(path) } : undefined });
    onDone();
  };

  const skip = () => {
    clearOnboardingResume(DEVICE_PROGRESS_ID);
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
    trackOnboarding("practice_started", { step: key, step_index: stepIndexFor(path, key) });
    noteSimStartSource("onboarding_practice");
    // The link leaves the page, so mark the intro seen here; it must not replay on return.
    markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
    clearOnboardingResume(DEVICE_PROGRESS_ID);
  };

  // Connect my league: the connect card when this page has one, otherwise the page's own connect form is next, so the cards are done.
  const haveLeague = () => (steps.includes("connect") ? go(steps.indexOf("connect")) : finish());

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

  const { ref: overlayRef, onKeyDown: overlayKeyDown } = useFullScreenOverlay<HTMLDivElement>(() => (step > 0 ? go(step - 1) : skip()), Boolean(portalRoot));
  // Esc goes one card back (like the Back link); only the first card, which has nothing before it, lets Esc leave.
  if (!portalRoot) return null;

  const card = modeCard ? { ...ONBOARDING_CARDS[key], title: MODE_TITLE, body: MODE_BODY } : ONBOARDING_CARDS[key];
  const primaryLabel = key === "welcome" ? WELCOME_CTA : key === "team" ? continueWithTeamLabel(team) : key === "level" ? "Continue" : isLast ? FINISH_LABEL : NEXT_LABEL;
  const connectCard = key === "connect";
  const welcome = key === "welcome";

  return createPortal(
    <div
      ref={overlayRef}
      tabIndex={-1}
      style={{ outline: "none" }}
      onKeyDown={overlayKeyDown}
      className={`onboarding-shell${friendsOn && !welcome ? " onboarding-shell--friends" : ""}`}
      role="region"
      aria-label="Welcome tour"
    >
      <div
        className="onboarding-content"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => onTouchEnd(e.changedTouches[0]?.clientX ?? 0, e.changedTouches[0]?.clientY ?? 0)}
      >
        {welcome ? (
          // Skip is on the first card too: a visitor who came to connect is never made to read the tour.
          <div className="onboarding-topbar onboarding-topbar--welcome">
            <button type="button" onClick={skip} className="onboarding-skip">
              {SKIP_LABEL}
            </button>
          </div>
        ) : (
          <div className="onboarding-topbar onboarding-topbar--steps">
            <RoundButton icon="chevron-left" label={BACK_LABEL} onClick={() => go(step - 1)} />
            <StepProgress label={stepAnchor(progress.value - 1, progress.total)} value={progress.value} total={progress.total} />
            <button type="button" onClick={skip} className="onboarding-skip">
              {SKIP_LABEL}
            </button>
          </div>
        )}

        <div className="onboarding-scroll">
          <div key={key} className={`onboarding-section onboarding-slide onboarding-slide--${direction}`} data-step={key}>
            {welcome ? <WelcomeSample /> : null}
            <h1 className="onboarding-headline onboarding-headline--sm">{card.title}</h1>
            {card.body ? <p className="onboarding-body">{card.body}</p> : null}

            {key === "plans" ? (
              <OnboardingPlans
                onContinue={() => (isLast ? finish() : go(step + 1))}
                onLeave={() => {
                  // The link leaves the page for checkout; mark the intro seen so it does not replay on return.
                  markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel");
                }}
              />
            ) : null}

            {key === "level" ? (
              <div className="ob-choices" {...levelRadios.group} aria-label={card.title}>
                {LEVEL_CHOICES.map((choice, choiceIndex) => {
                  const selected = path === choice.path;
                  return (
                    <button
                      key={choice.path}
                      type="button"
                      {...levelRadios.item(choiceIndex)}
                      onClick={() => pickPath(choice.path)}
                      className="ob-choice"
                      data-selected={selected ? "true" : "false"}
                    >
                      <GlyphWell name={choice.icon} tone={selected ? "accent" : undefined} />
                      <span className="ob-row-text">
                        <span className="ob-row-title">{choice.title}</span>
                        <span className="ob-row-body">{choice.body}</span>
                      </span>
                      {selected ? (
                        <span className="ob-choice-tick" aria-hidden="true">
                          <Icon name="check" size="sm" />
                        </span>
                      ) : (
                        <span className="ob-radio" data-on="false" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {key === "team" ? (
              <TeamPicker value={team} onPick={pickTeam} />
            ) : null}

            {key === "how" ? <HowSample team={team} /> : null}

            {key === "start" && !modeCard ? <StartSample /> : null}

            {modeCard ? (
              <ModeChoice
                onLeave={() => markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel")}
                onPractice={startPractice}
                onHaveLeague={haveLeague}
              />
            ) : null}

            {connectCard ? (
              <div className="onboarding-connect">
                <ConnectModeTabs>
                  {connectSlot}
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

        {welcome ? (
          <div className="onboarding-footer onboarding-footer--welcome">
            <Button onClick={next} fullWidth>
              {primaryLabel}
            </Button>
            {onSignIn ? (
              <button type="button" onClick={onSignIn} className="onboarding-link">
                {HAVE_ACCOUNT_LABEL}
              </button>
            ) : null}
          </div>
        ) : key === "start" && !modeCard ? (
          <FloatingFooter>
            <div className="onboarding-start-actions">
              <Button onClick={haveLeague} fullWidth data-testid="onboarding-start-connect">
                {CONNECT_CTA}
              </Button>
              <ButtonLink href={PRACTICE_WEB_PATH} variant="secondary" fullWidth onClick={startPractice} data-testid="onboarding-start-practice">
                {START_PRACTICE_LABEL}
              </ButtonLink>
            </div>
          </FloatingFooter>
        ) : connectCard || key === "plans" || modeCard ? null : (
          <FloatingFooter>
            <Button onClick={next} fullWidth disabled={key === "level" && !path} disabledReason={key === "level" && !path ? PLAIN_COPY.onboardingPickOne : undefined}>
              {primaryLabel}
            </Button>
          </FloatingFooter>
        )}
      </div>
    </div>,
    portalRoot,
  );
}
