"use client";

import Link from "next/link";
import { useMemo } from "react";

import { Chevron, DeskList, DeskSection, DestinationRow, SkeletonRows } from "@/components/desk/DeskParts";
import { beginnerScore, beginnerThree, beginnerThreeTitle, learnOneThing } from "@/lib/beginnerDesk";
import type { DeskData } from "@/lib/useDesk";
import { leagueHomePath } from "@/lib/leaguePlatform";
import { leagueSegmentHref, LEARN_PATH } from "@/lib/retiredRoutes";

import "./desk.css";

const ROUTE_SEGMENT = { matchup: "matchup", waivers: "waivers", trade_hub: "trade-hub" } as const;

/**
 * The Beginner Desk (experience level beginner or new_to_fantasy): your score in plain words, "Your 3 things this week" and
 * "Learn one thing". Not customizable. With no league it points at the practice season. Same data as the advanced Desk.
 */
export function BeginnerDesk({ desk }: { desk: DeskData }) {
  const score = beginnerScore(desk.glance);
  const things = beginnerThree(desk.glance);
  const learn = useMemo(() => learnOneThing(Math.floor(new Date().getTime() / 86_400_000)), []);
  const noLeague = desk.state === "no_league";
  return (
    <main className="desk" data-testid="desk-beginner" aria-labelledby="desk-title">
      <header className="desk-head">
        <div>
          <h1 id="desk-title" className="desk-title">
            The Desk
          </h1>
          {noLeague ? <p className="desk-summary">Practice season</p> : null}
        </div>
      </header>

      {desk.state === "loading" ? <SkeletonRows /> : null}
      {desk.state === "offline" ? (
        <p className="desk-note" role="status">
          You are offline. Your score will show here when you are back online.
        </p>
      ) : null}

      {noLeague ? (
        <DeskList>
          <DestinationRow title="Play a practice season" subtitle="Pick real players. When they play well, you score." href="/gm-game" />
          <DestinationRow title="I already have a league" subtitle="We only read it, we never change your lineup" href="/connect-league" />
          <DestinationRow title="Try the sample league" subtitle="Made-up league, no account needed" href="/sample-league" />
        </DeskList>
      ) : null}

      {score ? (
        <Link href={leagueHomePath(score.leagueId, score.leagueName)} className="desk-score-card" data-tone={score.tone} data-testid="beginner-score" style={{ display: "block" }}>
          <p className="desk-score-head">{score.headline}</p>
          <p className="desk-score-big">{score.numbers}</p>
        </Link>
      ) : null}

      {things.length > 0 ? (
        <DeskSection title={beginnerThreeTitle(things.length)} testId="beginner-things">
          <DeskList>
            {things.map((t) => (
              <Link key={t.key} className="desk-row" href={leagueSegmentHref(ROUTE_SEGMENT[t.route], t.leagueId, t.leagueName)} data-testid={`beginner-thing-${t.key}`}>
                <span className="desk-check" data-done={t.done ? "" : undefined} aria-hidden="true">
                  {t.done ? (
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <path d="M2 7.5l3.2 3L12 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </span>
                <span className="desk-row-main">
                  <span className="desk-row-title">{t.title}</span>
                  <span className="desk-row-sub">
                    {t.why}
                    <span className="sr-only">{t.done ? ". Done" : ". Not done yet"}</span>
                  </span>
                </span>
                <Chevron />
              </Link>
            ))}
          </DeskList>
        </DeskSection>
      ) : null}

      {learn ? (
        <DeskSection title="Learn one thing" testId="beginner-learn">
          <DeskList>
            <DestinationRow title={`What is ${learn.title}?`} subtitle={learn.body} href={`${LEARN_PATH}#${learn.key}`} />
          </DeskList>
        </DeskSection>
      ) : null}
    </main>
  );
}
