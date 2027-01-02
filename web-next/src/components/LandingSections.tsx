import Link from "next/link";

import { ButtonLink } from "@/components/Button";
import { LandingConnectLink } from "@/components/LandingConnectLink";
import { LandingCreateLink } from "@/components/LandingCreateLink";
import { LandingPlatforms } from "@/components/LandingPlatforms";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { SIM_QUICKSTART_PATH } from "@/lib/connectFlow";
import { LANDING_COMPARE, LANDING_EXAMPLE, LANDING_PLATFORM_NOTE, LANDING_PLATFORMS } from "@/lib/landingContent";
import { SAMPLE_ROUTE } from "@/lib/sampleLeague";

export const LANDING_HERO_CTA_ID = "lv2-hero-cta";

/** A made-up player's initials. The landing shows no real player, so there is no photo to show. */
function Initials({ name, tone }: { name: string; tone: "wr" | "rb" }) {
  return (
    <span className="lv3-initials" data-tone={tone} aria-hidden="true">
      {name.split(/[.\s]+/).map((part) => part[0]).join("")}
    </span>
  );
}

function Meter({ label, percent }: { label: string; percent: number }) {
  return (
    <div className="lv3-meter">
      <div>
        <span>{label}</span>
        <b>{percent}%</b>
      </div>
      <i aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </i>
    </div>
  );
}

/** What FantasyDesk looks like: a phone showing a made-up team's Today page. A picture, so nothing in it can be pressed. */
function LandingPhone() {
  const { team, start, winChance, score, pickup, trade } = LANDING_EXAMPLE;
  return (
    <figure className="lv3-example" aria-label="Example of the Today page">
      <div className="lv3-phone">
        <div className="lv3-phone-top">
          <b>Today</b>
          <span>{team}</span>
        </div>
        <div className="lv3-tile lv3-tile--lead">
          <div className="lv3-row">
            <Initials name={start.player} tone="wr" />
            <div>
              <b className="lv3-lead-title">Start {start.player}</b>
              <span>{start.instead}</span>
            </div>
            <em className="lv3-good">{start.gain}</em>
          </div>
          <p>{start.why}</p>
        </div>
        <div className="lv3-tile">
          <div className="lv3-score">
            <TeamHelmet team="DET" size={32} />
            <b>{score.you}</b>
            <b data-side="them">{score.them}</b>
            <TeamHelmet team="KC" size={32} />
          </div>
          <div className="lv3-win" aria-hidden="true">
            <i style={{ width: `${winChance}%` }} />
            <i />
          </div>
          <span className="lv3-win-label">{winChance}% to win</span>
        </div>
        <div className="lv3-tile lv3-tile--rows">
          <div className="lv3-row">
            <Initials name={pickup.player} tone="rb" />
            <div>
              <b>Pick up {pickup.player}</b>
              <span>{pickup.why}</span>
            </div>
          </div>
          <div className="lv3-row">
            <Initials name={trade.target} tone="wr" />
            <div>
              <b>Trade for {trade.target}</b>
              <span>Fair for both teams</span>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="lv3-caption">Example team, made-up players</figcaption>
    </figure>
  );
}

export function LandingHero() {
  return (
    <header className="lv2-hero lp-marketing">
      <div className="lv2-hero-copy">
        {/* For utm_campaign=share_card the h1 swaps to the shared-analysis line via a pre-paint flag (lib/landingShare.ts). */}
        <h1 className="lv2-h1">
          <span className="lp-default-only">Fantasy football advice for your exact team.</span>
          <span className="lp-share-only">Someone shared a FantasyDesk trade verdict. Get yours for your own league.</span>
        </h1>
        <p className="lv2-lede">Who to start, who to pick up, and whether that trade is fair. Ready every week.</p>
        <div className="lv2-cta-row" id={LANDING_HERO_CTA_ID}>
          <LandingCreateLink testId="landing-create" />
          <ButtonLink href={SIM_QUICKSTART_PATH} variant="secondary" fullWidth data-testid="practice-season-link">
            I&apos;m new, let me practice
          </ButtonLink>
        </div>
        <Link href={SAMPLE_ROUTE} className="tap-link lv3-sample" data-testid="sample-league-link">
          Or look around a sample league
        </Link>
        <p className="lv2-fine lv3-fine">No card needed. We never change your lineup.</p>
        <p className="lv3-works" data-testid="landing-platform-status">
          Works with{" "}
          {LANDING_PLATFORMS.map((name, index) => (
            <span key={name}>
              <LandingConnectLink className="lv3-works-link">{name}</LandingConnectLink>
              {index < LANDING_PLATFORMS.length - 2 ? ", " : index === LANDING_PLATFORMS.length - 2 ? " and " : "."}
            </span>
          ))}
        </p>
        <p className="lv2-fine lv3-fine">{LANDING_PLATFORM_NOTE}</p>
      </div>
      <LandingPhone />
    </header>
  );
}

export function LandingAnswers() {
  const { trade, pickup, playoffChance } = LANDING_EXAMPLE;
  return (
    <section aria-labelledby="lv3-answers-h" className="lv2-sec">
      <h2 id="lv3-answers-h" className="lv2-h2">
        Answers, not just numbers.
      </h2>
      <div className="lv3-three">
        <div className="onboarding-glass lv3-card">
          <h3 className="lv3-eyebrow">Is this trade fair?</h3>
          <div className="lv3-row lv3-row--split">
            <div>
              <span>You give</span>
              <b>{trade.give}</b>
            </div>
            <div>
              <span>You get</span>
              <b>{trade.get}</b>
            </div>
          </div>
          <em className="lv3-good">You win this one</em>
          <p>With the reason, for your roster.</p>
        </div>
        <div className="onboarding-glass lv3-card">
          <h3 className="lv3-eyebrow">Who should I pick up?</h3>
          <div className="lv3-row">
            <Initials name={pickup.player} tone="rb" />
            <div>
              <b>{pickup.player}, RB</b>
              <span>{pickup.why}</span>
            </div>
            <em className="lv3-good">Best fit</em>
          </div>
          <p>Ranked by what your team needs. For Sleeper leagues today.</p>
        </div>
        <div className="onboarding-glass lv3-card">
          <h3 className="lv3-eyebrow">Where do I stand?</h3>
          <Meter label="Playoff chance" percent={playoffChance} />
          <p>Your rank, your weak spots and what to do next.</p>
        </div>
      </div>
    </section>
  );
}

export function LandingPlay() {
  return (
    <section aria-label="Play in FantasyDesk" className="lv2-sec lv3-two">
      <div className="onboarding-glass lv3-card lv3-play" data-testid="landing-friends">
        <h2 className="lv2-h2">Play with friends.</h2>
        <p>
          Start a league, send a code, draft live and play a full season in weeks. Any time of year. Empty seats are filled by AI teams.
        </p>
        <p className="lv3-small">Joining is free. Starting one needs Pro. Players are made up.</p>
        <ButtonLink href="/sim-lobby" variant="secondary" fullWidth data-testid="friends-league-link">
          Start or join a league
        </ButtonLink>
      </div>
      <div className="onboarding-glass lv3-card lv3-play" data-testid="landing-new-to-fantasy">
        <h2 className="lv2-h2">New to fantasy?</h2>
        <p>Pick a team you like and play a practice season in Fantasy Sim. We suggest every pick and explain it in plain words.</p>
        <p className="lv3-small">Your first season is free. It uses made-up players.</p>
        <ButtonLink href={SIM_QUICKSTART_PATH} variant="secondary" fullWidth>
          Play a practice season
        </ButtonLink>
      </div>
    </section>
  );
}

export function LandingPlans() {
  return (
    <section aria-labelledby="lv2-terms-h" className="lv2-sec">
      <h2 id="lv2-terms-h" className="lv2-h2">
        Free to start.
      </h2>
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
      <div className="lv2-cta-row">
        <LandingCreateLink />
      </div>
      <LandingPlatforms />
    </section>
  );
}
