"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button, ButtonLink } from "@/components/Button";
import { GUIDE_CARD_CTA, GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";
import { OnboardingPlans } from "@/components/OnboardingPlans";
import { ModeChoice } from "@/components/friends/ModeChoice";
import { useFriendOptions } from "@/components/friends/useFriendOptions";
import { MODE_BODY, MODE_TITLE } from "@/lib/friendLeagues";
import { exampleForTeam } from "@/lib/beginnerLessons";
import { PhotoCard } from "@/components/ui/PhotoCard";
import { GlyphWell } from "@/components/friends/FriendGlyph";
import type { FriendGlyphName } from "@/lib/friendGlyphs";
import { ConnectModeTabs } from "@/components/ConnectModeTabs";
import { ScoreboardHero } from "@/components/ui/ScoreboardHero";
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
  PRACTICE_POINTS,
  PRACTICE_WEB_PATH,
  ROLES,
  SKIP_LABEL,
  SPORT_CHOICES,
  SPORT_SOON_LABEL,
  WELCOME_CTA,
  HAVE_ACCOUNT_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  findTeam,
  levelForPath,
  rolesBody,
  stepAnchor,
  stepIndexFor,
  stepsForPath,
  type OnboardingPath,
  type OnboardingStepKey,
} from "@/lib/onboardingFlow";

const SWIPE_THRESHOLD_PX = 50;
const SPORT_GLYPH: Record<string, FriendGlyphName> = { football: "football", basketball: "basketball", baseball: "baseball", hockey: "hockey" };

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
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const steps = stepsForPath(path);
  const key: OnboardingStepKey = steps[Math.min(step, steps.length - 1)];
  const isLast = step >= steps.length - 1;
  // Friends leagues: only when the server answers that they are on. Anything else leaves the practice card exactly as it was.
  const friends = useFriendOptions(key !== "welcome");
  const friendsOn = friends.status === "ready";
  const modeCard = key === "practice" && friendsOn;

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

  const card = modeCard ? { ...ONBOARDING_CARDS[key], title: MODE_TITLE, body: MODE_BODY } : ONBOARDING_CARDS[key];
  const primaryLabel = key === "welcome" ? WELCOME_CTA : key === "team" ? continueWithTeamLabel(team) : key === "level" ? "Continue" : isLast ? FINISH_LABEL : NEXT_LABEL;
  const connectCard = key === "connect";
  const welcome = key === "welcome";

  return createPortal(
    <div className={`onboarding-shell${friendsOn && !welcome ? " onboarding-shell--friends" : ""}`} role="region" aria-label="Welcome tour">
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
              <ScoreboardHero />
              <div className="onboarding-welcome-copy">
                <h1 className="onboarding-headline">{card.title}</h1>
                <p className="onboarding-body">{card.body}</p>
              </div>
            </div>
          ) : (
          <div key={key} className={`onboarding-section onboarding-slide onboarding-slide--${direction}`} data-step={key}>
            <h1 className="onboarding-headline onboarding-headline--sm">{card.title}</h1>
            <p className="onboarding-body">{key === "roles" ? rolesBody(team) : card.body}</p>
            {ONBOARDING_VISUALS[key] ? (
              <div className="onboarding-visual">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/landing/${ONBOARDING_VISUALS[key]}.webp`} alt={LANDING_VISUAL_ALT[ONBOARDING_VISUALS[key]!]} width={150} height={308} loading="lazy" />
              </div>
            ) : null}

            {key === "sports" && friendsOn ? (
              <ul className="ob-choices" role="group" aria-label="Sports" data-testid="onboarding-sports-cards">
                {SPORT_CHOICES.map((sport) => (
                  <li
                    key={sport.key}
                    role={sport.live ? "checkbox" : undefined}
                    aria-checked={sport.live ? true : undefined}
                    aria-disabled={sport.live ? undefined : true}
                    aria-label={sport.live ? `${sport.title}, selected` : `${sport.title}, ${SPORT_SOON_LABEL}`}
                    className="ob-choice"
                    data-selected={sport.live ? "true" : "false"}
                    style={sport.live ? undefined : { color: "var(--color-text-secondary)" }}
                  >
                    <GlyphWell name={SPORT_GLYPH[sport.key] ?? "football"} tone={sport.live ? "accent" : undefined} />
                    <span className="ob-row-text">
                      <span className="ob-row-title">{sport.title}</span>
                      {sport.body ? <span className="ob-row-body">{sport.body}</span> : null}
                    </span>
                    {sport.live ? (
                      <span className="ob-choice-tick" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3.5 8.5l3 3 6-7" />
                        </svg>
                      </span>
                    ) : (
                      <span className="ob-choice-soon">{SPORT_SOON_LABEL}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}

            {key === "sports" && !friendsOn ? (
              <ul className="ob-list" role="group" aria-label="Sports">
                {SPORT_CHOICES.map((sport) => (
                  <li
                    key={sport.key}
                    role={sport.live ? "checkbox" : undefined}
                    aria-checked={sport.live ? true : undefined}
                    aria-disabled={sport.live ? undefined : true}
                    aria-label={sport.live ? `${sport.title}, selected` : `${sport.title}, ${SPORT_SOON_LABEL}`}
                    className="ob-row"
                    style={sport.live ? undefined : { color: "var(--color-text-secondary)" }}
                  >
                    <span className="ob-row-text">
                      <span className="ob-row-title">{sport.title}</span>
                      {sport.body ? <span className="ob-row-body">{sport.body}</span> : null}
                    </span>
                    {sport.live ? (
                      <span className="ob-check" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3.5 8.5l3 3 6-7" />
                        </svg>
                      </span>
                    ) : (
                      <span className="ob-row-end">{SPORT_SOON_LABEL}</span>
                    )}
                  </li>
                ))}
              </ul>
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
                      <span>{t.code}</span>
                    </button>
                  ))}
                </div>
                {friendsOn && findTeam(team) && exampleForTeam(team) ? (
                  <div data-testid="onboarding-team-example">
                    <PhotoCard
                      tall
                      player={{ id: exampleForTeam(team)!.id, name: exampleForTeam(team)!.name, team: exampleForTeam(team)!.team, position: exampleForTeam(team)!.pos }}
                      title={findTeam(team)!.name}
                      sub={`Examples start with ${exampleForTeam(team)!.name}`}
                      detail={`${exampleForTeam(team)!.pos} for the ${findTeam(team)!.name}`}
                    />
                  </div>
                ) : findTeam(team) ? (
                  <div className="ob-list" data-testid="onboarding-team-confirm">
                    <PhotoRow last leading={<TeamLogo code={findTeam(team)!.code} />} title={findTeam(team)!.name} sub="Your starting team" />
                  </div>
                ) : null}
              </>
            ) : null}

            {key === "roles" ? (
              <ul className="ob-list">
                {ROLES.map((r) => (
                  <ListItem key={r.tag} lead={r.tag} title={r.title} body={r.body} />
                ))}
              </ul>
            ) : null}

            {key === "how" ? (
              <>
                <ul className="ob-list" data-testid="onboarding-how">
                  {HOW_POINTS.map((p) => (
                    <ListItem key={p.title} title={p.title} body={p.body} />
                  ))}
                </ul>
                <ButtonLink href={PRACTICE_WEB_PATH} variant="secondary" fullWidth onClick={startPractice} data-testid="onboarding-how-practice">
                  {NO_LEAGUE_PRACTICE_LABEL}
                </ButtonLink>
              </>
            ) : null}

            {modeCard ? (
              <ModeChoice
                onLeave={() => markOnboardingStepCompleted(DEVICE_PROGRESS_ID, "carousel")}
                onPractice={startPractice}
                onHaveLeague={() => go(steps.indexOf("connect"))}
              />
            ) : null}

            {key === "practice" && !modeCard ? (
              <>
                <ul className="ob-list" data-testid="onboarding-game-card">
                  {PRACTICE_POINTS.map((p) => (
                    <ListItem key={p.title} title={p.title} body={p.body} />
                  ))}
                </ul>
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
              {connectCard || key === "plans" || modeCard ? null : (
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
