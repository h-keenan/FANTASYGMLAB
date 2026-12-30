import { leaguePageAvailable } from "@/lib/leaguePlatform";
import { ButtonLink } from "@/components/Button";
import { SectionHeading } from "@/components/SectionHeading";
import { Icon } from "@/components/ui/Icon";

/**
 * "What to do next" link row for screens that otherwise end in a dead end
 * (Alerts, Matchup). Each step is a real league page; the label says what
 * the user gets there, not just the page name. Shared with the app's
 * NextSteps (mobile/src/components/NextSteps.tsx): keep the step list and
 * copy identical.
 */
export type NextStepKey = "matchup" | "waivers" | "trade-hub" | "trade-finder" | "trade-analyzer" | "my-team" | "alerts" | "gm-plan";

const STEPS: Record<NextStepKey, { label: string; segment: string; hash?: string }> = {
  matchup: { label: "Check your lineup", segment: "matchup" },
  waivers: { label: "Find a waiver add", segment: "waivers" },
  "trade-hub": { label: "See trade ideas", segment: "trade-hub" },
  "trade-analyzer": { label: "Analyze a trade", segment: "trade-analyzer" },
  "trade-finder": { label: "See other packages in Trade Finder", segment: "trade-finder" },
  "my-team": { label: "Review your roster", segment: "my-team" },
  // Alerts is a section of Today (2026-11-16 nav consolidation).
  alerts: { label: "See news on your players", segment: "dashboard", hash: "alerts" },
  "gm-plan": { label: "Open your GM Plan", segment: "gm-plan" },
};

/** The step's link, or null when this league cannot open that page (an imported league has no Trade Ideas, Finder, Waivers or GM Plan). */
export function nextStepHref(step: NextStepKey, leagueId: string, leagueName: string): string | null {
  const { segment, hash } = STEPS[step];
  if (!leaguePageAvailable(segment, leagueId)) return null;
  return `/${segment}/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}${hash ? `#${hash}` : ""}`;
}

export function NextSteps({
  title = "What to do next",
  steps,
  leagueId,
  leagueName,
}: {
  title?: string;
  steps: NextStepKey[];
  leagueId: string;
  leagueName: string;
}) {
  if (!leagueId) return null;
  // Never offer a page this league cannot open (an imported league has no Trade Ideas, Finder, Waivers or GM Plan).
  const open = steps.flatMap((step) => {
    const href = nextStepHref(step, leagueId, leagueName);
    return href ? [{ step, href }] : [];
  });
  if (open.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="next-steps-title" data-testid="next-steps">
      <SectionHeading id="next-steps-title">{title}</SectionHeading>
      <div className="flex flex-wrap gap-2">
        {open.map(({ step, href }) => (
          <ButtonLink key={step} variant="secondary" size="sm" href={href}>
            {STEPS[step].label} <Icon name="arrow-right" size="sm" />
          </ButtonLink>
        ))}
      </div>
    </section>
  );
}
