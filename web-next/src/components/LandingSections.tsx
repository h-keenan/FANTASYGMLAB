import Link from "next/link";

import { LandingCreateLink } from "@/components/LandingCreateLink";
import { LandingPlatforms } from "@/components/LandingPlatforms";
import { LandingSimCarousel } from "@/components/LandingSimCarousel";
import {
  LANDING_BEATS,
  LANDING_COMPARE,
  LANDING_PLATFORMS,
  LANDING_PLATFORM_LEGEND,
  LANDING_STEPS,
  LANDING_TERMS,
} from "@/lib/landingContent";
import { SIM_QUICKSTART_PATH } from "@/lib/connectFlow";
import { LANDING_VISUAL_ALT, type LandingVisualKey } from "@/lib/onboardingFlow";
import { SAMPLE_ROUTE } from "@/lib/sampleLeague";

export const LANDING_HERO_CTA_ID = "lv2-hero-cta";

function Phone({ visual, eager = false }: { visual: LandingVisualKey; eager?: boolean }) {
  return (
    <div className="lv2-phone">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/landing/${visual}.webp`} alt={LANDING_VISUAL_ALT[visual]} width={390} height={800} loading={eager ? "eager" : "lazy"} />
    </div>
  );
}

export function LandingHero() {
  return (
    <header className="lv2-hero lp-marketing">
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
          <Link href={SAMPLE_ROUTE} className="lv2-btn lv2-btn-quiet" data-testid="sample-league-link">
            Try a sample league, no account needed
          </Link>
        </div>
        <p className="lv2-fine">Read-only. We never ask for your Sleeper or Yahoo password and never change your lineup.</p>
      </div>
      <div className="lv2-hero-visual">
        <Phone visual="today" eager />
        <p className="lv2-cap">Today: your top priority, in plain words. Illustration.</p>
      </div>
    </header>
  );
}

export function LandingConnectStrip() {
  return (
    <section aria-labelledby="lv2-connect-h" className="lv2-sec">
      <div className="lv2-eyebrow">Connect your league</div>
      <h2 id="lv2-connect-h" className="lv2-h2">
        Bring your league from any major platform.
      </h2>
      <ul className="lv2-pgrid" data-testid="landing-platform-status">
        {LANDING_PLATFORMS.map((pf) => (
          <li key={pf.name} className="lv2-pl onboarding-glass" data-full={pf.full ? "true" : "false"}>
            <b>{pf.name}</b>
            <i className={`lv2-dot ${pf.full ? "lv2-dot-full" : "lv2-dot-part"}`} aria-hidden="true" />
            <span>{pf.note}</span>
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
      <div className="lv2-eyebrow">What you get</div>
      <h2 id="lv2-beats-h" className="lv2-h2">
        One place that knows your team.
      </h2>
      {LANDING_BEATS.map((b, i) => (
        <div key={b.key} className={`lv2-beat${i % 2 ? " lv2-beat--rev" : ""}`}>
          <div>
            <h3 className="lv2-h3">{b.title}</h3>
            <p className="lv2-body">{b.body}</p>
            {b.tag ? <span className="lv2-tag">{b.tag}</span> : null}
          </div>
          <Phone visual={b.key} />
        </div>
      ))}
      <p className="lv2-fine">Screens are drawn illustrations, not live data.</p>
    </section>
  );
}

export function LandingNewToFantasy() {
  return (
    <section aria-labelledby="lpx-new-heading" className="lv2-sec" data-testid="landing-new-to-fantasy">
      <div className="lv2-eyebrow">New to fantasy?</div>
      <h2 id="lpx-new-heading" className="lv2-h2">
        Start with a team you like. We explain the rest.
      </h2>
      <ol className="lv2-steps">
        {LANDING_STEPS.map((s, i) => (
          <li key={s.title} className="lv2-step onboarding-glass">
            <span className="lv2-step-n" aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <h3 className="lv2-h3 lv2-h3--sm">{s.title}</h3>
              <p>{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LandingSim() {
  return (
    <section aria-labelledby="lv2-sim-h" className="lv2-sec">
      <div className="lv2-eyebrow">Fantasy Sim</div>
      <h2 id="lv2-sim-h" className="lv2-h2">
        Practice season. Your first one is free.
      </h2>
      <p className="lv2-lede lv2-lede--sec">
        Draft a team, run your lineup, make trades and play every week to a final grade. A safe way to learn before you play for real.
      </p>
      <LandingSimCarousel />
      <div className="lv2-chips">
        <span className="lv2-chip lv2-chip--gold">1 free season</span>
        <span className="lv2-chip">Draft, every week, playoffs, final grade</span>
        <span className="lv2-chip">Pro adds more seasons and dynasty</span>
      </div>
      <div className="lv2-cta-row">
        <Link href={SIM_QUICKSTART_PATH} className="lv2-btn lv2-btn-primary" data-testid="practice-season-link">
          Start a practice season
        </Link>
      </div>
      <p className="lv2-fine">Fantasy Sim uses generated players, not real NFL players.</p>
    </section>
  );
}

export function LandingPlainTerms() {
  return (
    <section aria-labelledby="lv2-terms-h" className="lv2-sec">
      <div className="lv2-eyebrow">Plain terms</div>
      <h2 id="lv2-terms-h" className="lv2-h2">
        Free to start. Pro when you want the full picture.
      </h2>
      <div className="lv2-trust">
        {LANDING_TERMS.map((t) => (
          <div key={t.title} className="onboarding-glass lv2-trust-card">
            <h3 className="lv2-h3 lv2-h3--sm">{t.title}</h3>
            <p>{t.body}</p>
          </div>
        ))}
      </div>
      <div className="onboarding-glass lv2-cmp">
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
        <Link href={SAMPLE_ROUTE} className="lv2-btn lv2-btn-quiet">
          Try a sample league
        </Link>
      </div>
      <LandingPlatforms />
    </section>
  );
}
