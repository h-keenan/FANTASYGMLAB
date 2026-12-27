import Link from "next/link";

import { NavDestinationGlyph } from "@/components/NavDestinationGlyph";
import { ButtonLink } from "@/components/Button";
import { LandingCreateLink } from "@/components/LandingCreateLink";
import { LandingSignInLink } from "@/components/LandingSignInLink";
import { ScoreboardHero } from "@/components/ui/ScoreboardHero";
import { LandingPlatforms } from "@/components/LandingPlatforms";
import { LandingSimCarousel } from "@/components/LandingSimCarousel";
import {
  LANDING_SCREEN_SLIDES,
  LANDING_SIM_POINTS,
  LANDING_COMPARE,
  LANDING_PLATFORMS,
  LANDING_PLATFORM_LEGEND,
  LANDING_STEPS,
  LANDING_TERMS,
} from "@/lib/landingContent";
import { PLAY_LABEL, SIM_LABEL } from "@/lib/onboardingFlow";
import { SIM_QUICKSTART_PATH } from "@/lib/connectFlow";
import { GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";
import { HUB_PATH, TRADE_ANALYZER_PUBLIC_PATH } from "@/lib/seo/site";
import { SAMPLE_ROUTE } from "@/lib/sampleLeague";

export const LANDING_HERO_CTA_ID = "lv2-hero-cta";

export function LandingHero() {
  return (
    <header className="lv2-hero lp-marketing">
      <div className="lv2-hero-visual">
        <ScoreboardHero />
      </div>
      <div className="lv2-hero-copy">
        {/* For utm_campaign=share_card the h1 swaps to the shared-analysis line via a pre-paint flag (lib/landingShare.ts). */}
        <h1 className="lv2-h1">
          <span className="lp-default-only">Fantasy football advice for your exact roster.</span>
          <span className="lp-share-only">Someone shared a FantasyDesk trade verdict. Get yours for your own league.</span>
        </h1>
        <p className="lv2-lede">
          Connect your league from Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague. See who to start, where your team stands and
          whether a trade is fair. New to fantasy? Play a practice season first.
        </p>
        <div className="lv2-cta-row" id={LANDING_HERO_CTA_ID}>
          <LandingCreateLink testId="landing-create" />
          <LandingSignInLink />
          <ButtonLink href={SAMPLE_ROUTE} variant="ghost" fullWidth data-testid="sample-league-link">
            Try a sample league, no account needed
          </ButtonLink>
        </div>
        <p className="lv2-fine">Read-only. We never ask for your Sleeper or Yahoo password and never change your lineup.</p>
      </div>
    </header>
  );
}

export function LandingConnectStrip() {
  return (
    <section aria-labelledby="lv2-connect-h" className="lv2-sec">
      <h2 id="lv2-connect-h" className="lv2-h2">
        Bring your league from any major platform.
      </h2>
      <ul className="ob-list lv2-pgrid" data-testid="landing-platform-status">
        {LANDING_PLATFORMS.map((pf) => (
          <li key={pf.name} className="ob-row lv2-pl" data-full={pf.full ? "true" : "false"}>
            <span className="ob-row-text">
              <b className="ob-row-title">{pf.name}</b>
              <span className="ob-row-body">{pf.note}</span>
            </span>
            <i className={`lv2-dot ${pf.full ? "lv2-dot-full" : "lv2-dot-part"}`} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <p className="lv2-fine">
        <i className="lv2-dot lv2-dot-full" aria-hidden="true" /> {LANDING_PLATFORM_LEGEND.full}
        &nbsp;&nbsp;
        <i className="lv2-dot lv2-dot-part" aria-hidden="true" /> {LANDING_PLATFORM_LEGEND.partial}
      </p>
    </section>
  );
}

export function LandingBeats() {
  return (
    <section aria-labelledby="lv2-beats-h" className="lv2-sec">
      <h2 id="lv2-beats-h" className="lv2-h2">
        One place that knows your team.
      </h2>
      <LandingSimCarousel slides={LANDING_SCREEN_SLIDES} label="FantasyDesk screens" eagerFirst />
      <p className="lv2-fine lv2-fine--center">Screens from the sample league. Every team, player and number is made up.</p>
    </section>
  );
}

export function LandingNewToFantasy() {
  return (
    <section aria-labelledby="lpx-new-heading" className="lv2-sec" data-testid="landing-new-to-fantasy">
      <h2 id="lpx-new-heading" className="lv2-h2">
        Start with a team you like. We explain the rest.
      </h2>
      <ol className="ob-list lv2-steps">
        {LANDING_STEPS.map((s) => (
          <li key={s.title} className="ob-row">
            <span className="ob-row-text">
              <h3 className="ob-row-title">{s.title}</h3>
              <span className="ob-row-body">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="lv2-learn" data-testid="landing-learn-links">
        Want to read first? See{" "}
        <Link href={GUIDE_WEB_PATH}>how to start your first league</Link>, check{" "}
        <Link href={TRADE_ANALYZER_PUBLIC_PATH}>whether a trade is fair</Link>, browse the{" "}
        <Link href={HUB_PATH}>free player rankings and tools</Link>, or learn{" "}
        <Link href="/methodology">how we value players</Link>.
      </p>
    </section>
  );
}

export function LandingSim() {
  return (
    <section aria-labelledby="lv2-sim-h" className="lv2-sec">
      <h2 id="lv2-sim-h" className="lv2-h2 lv2-h2--icon">
        <span className="lv2-sim-glyph" aria-hidden="true">
          <NavDestinationGlyph name="fantasySim" size={28} />
        </span>
        Practice season. Your first one is free.
      </h2>
      <div className="lv2-game" data-testid="landing-sim-card">
        <div className="lv2-game-head">
          <span className="lv2-game-label">
            <NavDestinationGlyph name="fantasySim" size={20} /> {SIM_LABEL}
          </span>
          <span className="lv2-fine">1 free season</span>
        </div>
        <p className="lv2-lede lv2-lede--sec">
          Draft a team, run your lineup, make trades and play every week to a final grade. A safe way to learn before you play for real.
        </p>
        <ul className="ob-list lv2-trust" data-testid="landing-sim-points">
          {LANDING_SIM_POINTS.map((t) => (
            <li key={t.title} className="ob-row">
              <span className="ob-row-text">
                <h3 className="ob-row-title">{t.title}</h3>
                <span className="ob-row-body">{t.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="lv2-fine">Draft, every week, playoffs, final grade. Pro adds more seasons and dynasty.</p>
        <div className="lv2-cta-row">
          <ButtonLink href={SIM_QUICKSTART_PATH} variant="primary" fullWidth data-testid="practice-season-link">
            {PLAY_LABEL}
          </ButtonLink>
        </div>
        <p className="lv2-fine">Fantasy Sim uses generated players, not real NFL players.</p>
      </div>
    </section>
  );
}

export function LandingPlainTerms() {
  return (
    <section aria-labelledby="lv2-terms-h" className="lv2-sec">
      <h2 id="lv2-terms-h" className="lv2-h2">
        Free to start. Pro when you want the full picture.
      </h2>
      <ul className="ob-list lv2-trust">
        {LANDING_TERMS.map((t) => (
          <li key={t.title} className="ob-row">
            <span className="ob-row-text">
              <h3 className="ob-row-title">{t.title}</h3>
              <span className="ob-row-body">{t.body}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="lv2-cmp">
        <table>
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col">Free</th>
              <th scope="col" className="lv2-cmp-pro">
                Pro
              </th>
            </tr>
          </thead>
          <tbody>
            {LANDING_COMPARE.map((r) => (
              <tr key={r.feature}>
                <td>{r.feature}</td>
                <td>{r.free}</td>
                <td>{r.pro}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LandingFinal() {
  return (
    <section aria-labelledby="lv2-final-h" className="lv2-sec lv2-final">
      <h2 id="lv2-final-h" className="lv2-h2">
        See what FantasyDesk says about your team.
      </h2>
      <div className="lv2-cta-row">
        <LandingCreateLink />
        <ButtonLink href={SAMPLE_ROUTE} variant="ghost" fullWidth>
          Try a sample league
        </ButtonLink>
      </div>
      <LandingPlatforms />
    </section>
  );
}
