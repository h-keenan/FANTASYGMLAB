import Link from "next/link";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { LandingCreateLink } from "@/components/LandingCreateLink";
import { LandingPlatforms } from "@/components/LandingPlatforms";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { SIM_QUICKSTART_PATH } from "@/lib/connectFlow";
import { LANDING_COMPARE, LANDING_EXAMPLE } from "@/lib/landingContent";
import { LANDING_TRADE } from "@/lib/landingTrade";
import { tradeSideLabels } from "@/lib/tradeCard";

/** The hero's connect card section. The sticky button watches it: it shows only while this is out of view. */
export const LANDING_CONNECT_SECTION_ID = "get-started";

/** A made-up team's advice for the week, as one card. A picture, so nothing in it can be pressed. Helmets stand in for photos: no real player appears on this page. */
function LandingWeek() {
  const { start, winChance, score, pickup } = LANDING_EXAMPLE;
  return (
    <section aria-labelledby="lv4-week-h" className="lv4-week lp-marketing" data-testid="landing-week">
      <h2 id="lv4-week-h" className="lv2-h2 lv4-h2">
        What you get every week
      </h2>
      <p className="lv4-sub">Example team, made-up players</p>
      <div className="lv4-panel onboarding-glass">
        <div className="lv4-row">
          <TeamHelmet team={start.team} size={44} />
          <div>
            <b className="lv4-lead">Start {start.player}</b>
            <span>{start.instead}</span>
          </div>
          <em className="lv3-good">{start.gain}</em>
        </div>
        <p className="lv4-why">{start.why}</p>
        <div className="lv4-row lv4-row--rule">
          <TeamHelmet team={pickup.team} size={38} />
          <div>
            <b>Pick up {pickup.player}</b>
            <span>RB. {pickup.why}</span>
          </div>
        </div>
        <div className="lv4-row lv4-row--rule">
          <div>
            <b>
              You&apos;re ahead, {score.you} to {score.them}
            </b>
            <span>{winChance}% to win this week</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The top of the page: headline and one line, then the connect card (`connect`, the island: the Sleeper username field and its
 * ways out), then on a computer the example card beside them. The headline, line and example are server-rendered text.
 */
export function LandingHero({ connect }: { connect: ReactNode }) {
  return (
    <header className="lv2-hero lv4-hero">
      <div className="lv4-main">
        <div className="lp-marketing">
          {/* For utm_campaign=share_card the h1 swaps to the shared-analysis line via a pre-paint flag (lib/landingShare.ts). */}
          <h1 className="lv2-h1">
            <span className="lp-default-only">Fantasy football advice for your exact team.</span>
            <span className="lp-share-only">Someone shared a FantasyDesk trade verdict. Get yours for your own league.</span>
          </h1>
          <p className="lv2-lede">Who to start, who to pick up, and whether that trade is fair. Ready every week.</p>
        </div>
        <section id={LANDING_CONNECT_SECTION_ID} aria-label="Connect your league" className="lv4-connect">
          {connect}
        </section>
      </div>
      <LandingWeek />
    </header>
  );
}

function TradeSideRows({ label, rows }: { label: string; rows: readonly { key: string; name: string; team?: string; detail?: string; pick?: string }[] }) {
  return (
    <div className="lv4-side">
      <span className="lv4-side-label">{label}</span>
      {rows.map((row) => (
        <div className="lv4-row" key={row.key}>
          {row.pick ? <span className="lv4-pick">{row.pick}</span> : <TeamHelmet team={row.team} size={38} />}
          <div>
            <b>{row.name}</b>
            {row.detail ? <span>{row.detail}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LandingTrade() {
  const labels = tradeSideLabels();
  return (
    <section aria-labelledby="lv4-trade-h" className="lv2-sec lv4-trade">
      <h2 id="lv4-trade-h" className="lv2-h2 lv4-h2">
        {LANDING_TRADE.title}
      </h2>
      <p className="lv4-sub lv4-verdict">{LANDING_TRADE.verdict}</p>
      <div className="lv4-panel onboarding-glass" data-testid="landing-trade">
        <TradeSideRows label={labels.get} rows={LANDING_TRADE.get} />
        <div className="lv4-rule" aria-hidden="true" />
        <TradeSideRows label={labels.send} rows={LANDING_TRADE.send} />
        <p className="lv4-example-tag">Example trade, made-up players</p>
      </div>
    </section>
  );
}

export function LandingPlay() {
  return (
    <section aria-label="Play in FantasyDesk" className="lv2-sec lv4-play">
      <div className="lv4-friends" data-testid="landing-friends">
        <h2 className="lv2-h2 lv4-h2">Play with friends</h2>
        <p className="lv4-sub">
          Start a league, send a code, draft live and play a full season in weeks. Any time of year. Empty seats are filled by AI teams.
        </p>
        <p className="lv4-fine">Joining is free. Starting one needs Pro. Players are made up.</p>
        <ButtonLink href="/sim-lobby" variant="secondary" data-testid="friends-league-link" className="lv4-wide-button">
          Start or join a league
        </ButtonLink>
      </div>
      <p className="lv4-new" data-testid="landing-new-to-fantasy">
        <b>New to fantasy?</b> Your first practice season is free, and we explain every pick.{" "}
        <Link href={SIM_QUICKSTART_PATH} className="lv4-link">
          Start practicing
        </Link>
      </p>
    </section>
  );
}

export function LandingPlans() {
  return (
    <section aria-labelledby="lv2-terms-h" className="lv2-sec">
      <h2 id="lv2-terms-h" className="lv2-h2">
        What&apos;s free and what&apos;s Pro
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
      <div className="lv2-cta-row lv4-plans-cta">
        <LandingCreateLink surface="plans" fullWidth={false} />
      </div>
      <LandingPlatforms />
    </section>
  );
}
