"use client";

import { Button } from "@/components/Button";
import { StoryCarousel, type StoryPage } from "@/components/ui/StoryCarousel";
import { BB_COPY, BB_FIRST_RUN_DAYS, bbStepLabel } from "@/lib/basketballView";

/** The week strip on step 1: seven days, the game that counts lit in orange, the other games a lighter dot. */
function WeekStrip() {
  const { letters, counted, otherGames } = BB_FIRST_RUN_DAYS;
  return (
    <div className="bb-week-strip" aria-hidden="true" data-testid="basketball-week-strip">
      {letters.map((letter, i) => (
        <div key={i} className={`bb-week-day${i === counted ? " bb-week-day-counted" : ""}`}>
          {letter}
          <i className={(otherGames as readonly number[]).includes(i) ? "bb-week-dot-game" : undefined} />
        </div>
      ))}
    </div>
  );
}

/**
 * First-run cards for basketball, on the shared StoryCarousel (swipe, tap or arrows; the X skips). Twin of the app's
 * components/BasketballFirstRun.tsx; every word is in lib/basketballView.ts.
 */
export function BasketballFirstRun({ onDone }: { onDone: () => void }) {
  const steps = BB_COPY.firstRunSteps;
  const pages: StoryPage[] = steps.map((step, i) => ({
    key: `step-${i + 1}`,
    label: bbStepLabel(i, steps.length),
    header: { eyebrow: bbStepLabel(i, steps.length), title: step.title },
    content: (
      <div className="bb-first-run bb-scope">
        {i === 0 ? <WeekStrip /> : null}
        <p className="text-body">{step.body}</p>
      </div>
    ),
    footer:
      i === steps.length - 1 ? (
        <Button fullWidth variant="primary" onClick={onDone} data-testid="basketball-first-run-done">
          {BB_COPY.firstRunDone}
        </Button>
      ) : undefined,
  }));
  return <StoryCarousel title={BB_COPY.firstRunTitle} pages={pages} onClose={onDone} testId="basketball-first-run" className="bb-scope bb-story" />;
}
