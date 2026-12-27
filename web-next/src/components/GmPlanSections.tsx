import { TERMS } from "@/lib/terms";
import Link from "next/link";

import { InfoMark } from "@/components/ui/InfoMark";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { IconRow } from "@/components/IconRow";
import { CompactModule } from "@/components/ui/CompactModule";
import { WhyLine } from "@/components/ui/WhyLine";
import { ToneBadge } from "@/components/ToneBadge";
import { TEAM_STANCE_OPTIONS, type TeamStance } from "@/lib/api";
import type { DeadlineBanner } from "@/lib/gmPlanSnapshot";
import { SkeletonBlock } from "@/components/Skeleton";
import { PageTitle } from "@/components/PageTitle";
import { Icon } from "@/components/ui/Icon";

export const GM_PLAN_TABS = [
  { label: "Overview", value: "overview", glyph: "overview" },
  { label: "Trades", value: "trades", glyph: "trades" },
  { label: "Core", value: "core", glyph: "core" },
  { label: TERMS.watchlist, value: "watching", glyph: "watching" },
] as const;
export type GmPlanTab = (typeof GM_PLAN_TABS)[number]["value"];

export function isGmPlanTab(value: string | null | undefined): value is GmPlanTab {
  return GM_PLAN_TABS.some((tab) => tab.value === value);
}

const STANCE_LOOK: Record<TeamStance, { color: string; tagline: string; help: "stanceRebuilding" | "stanceCompeting" | "stanceBalanced" }> = {
  rebuilding: { color: "var(--color-information)", tagline: "Youth + picks", help: "stanceRebuilding" },
  competing: { color: "var(--color-success)", tagline: "Win now", help: "stanceCompeting" },
  balanced: { color: "var(--color-accent)", tagline: "Both ways", help: "stanceBalanced" },
};

/** Team Situation: the declared-stance cards, the info tip, and the real trade-deadline banner. */
export function TeamSituationCard({
  stance,
  onPick,
  banner,
  pastDeadline,
  tradeHubHref,
}: {
  stance: TeamStance | "";
  onPick: (value: string) => void;
  banner: DeadlineBanner;
  pastDeadline: boolean;
  tradeHubHref?: string;
}) {
  const selected = TEAM_STANCE_OPTIONS.find((option) => option.value === stance);
  const selectedLook = selected ? STANCE_LOOK[selected.value] : null;
  const copy = useExperienceCopy();
  return (
    <CompactModule
      id="gmplan.situation"
      title="Team situation"
      icon="plan"
      tone="accent"
      value={selected ? selected.label : "Not set"}
      valueTone={selected ? "accent" : "muted"}
      defaultOpen={!selected}
      parts={[
        banner ? { key: "deadline", text: `Trade deadline Wk ${banner.week}` } : pastDeadline ? { key: "deadline", text: "Past the trade deadline", tone: "muted" } : { key: "how", text: "How you see this team" },
      ]}
    >
      <div className="flex items-center">
        <span className="text-xs font-semibold" style={{ color: "var(--color-text-muted)" }}>
          How you see this team
        </span>
        <InfoMark
          label="how you see this team"
          lines={[
            "Tell us how you see this team right now. We'll lean trade-idea language toward that stance, and use it to shape your trade and lineup value adjustments too.",
            selectedLook ? copy.help(selectedLook.help) : null,
          ]}
        />
      </div>
      <SegmentedControl<TeamStance>
        ariaLabel="Team stance"
        options={TEAM_STANCE_OPTIONS.map((option) => ({ key: option.value, label: option.label }))}
        active={stance as TeamStance}
        onChange={onPick}
        testId="stance-select"
      />
      {selected && selectedLook ? (
        <WhyLine line={`${selected.label}: ${selectedLook.tagline}`} label={`${selected.label} stance`} testId="stance-why">
          {selected.description}
        </WhyLine>
      ) : (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Pick the stance that fits your team right now: {TEAM_STANCE_OPTIONS.map((option) => `${option.label}, ${STANCE_LOOK[option.value].tagline.toLowerCase()}`).join("; ")}.
        </p>
      )}
      {banner ? (
        <DeadlineLink href={tradeHubHref}>
          <ToneBadge label={`Week ${banner.week}`} color="var(--color-accent)" />
          <span className="flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
              Trade deadline: Week {banner.week}
            </span>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {selected ? "Your stance shapes the trade ideas below." : "Declaring a stance sharpens your recommendations."}
            </span>
          </span>
          {tradeHubHref ? (
            <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
              <Icon name="arrow-right" size="md" />
            </span>
          ) : null}
        </DeadlineLink>
      ) : pastDeadline ? (
        <IconRow icon="clock" color="var(--color-text-muted)" textClassName="text-xs font-bold">
          Past the trade deadline
        </IconRow>
      ) : null}
    </CompactModule>
  );
}

function DeadlineLink({ href, children }: { href?: string; children: React.ReactNode }) {
  const style = {
    background: "color-mix(in srgb, var(--color-accent) 10%, transparent)",
    borderTop: "1px solid color-mix(in srgb, var(--color-accent) 40%, transparent)",
    borderRight: "1px solid color-mix(in srgb, var(--color-accent) 40%, transparent)",
    borderBottom: "1px solid color-mix(in srgb, var(--color-accent) 40%, transparent)",
  };
  const cls = "flex items-center gap-3 px-3 py-2";
  return href ? (
    <Link href={href} className={cls} style={style} data-testid="deadline-banner">
      {children}
    </Link>
  ) : (
    <div className={cls} style={style} data-testid="deadline-banner">
      {children}
    </div>
  );
}

/** Loading skeleton that reserves the final page's block heights. */
export function GmPlanSkeleton({ leagueName }: { leagueName: string }) {
  const block = (height: number, key: string) => (
    <SkeletonBlock key={key} height={height} />
  );
  return (
    <main className="page-shell" aria-busy="true">
      <header className="flex flex-col gap-1">
        <PageTitle page="GM Plan" leagueName={leagueName} />
      </header>
      <span className="sr-only" role="status">
        Loading GM Plan
      </span>
      {[block(44, "tabs"), block(190, "situation"), block(250, "snapshot"), block(330, "trades")]}
    </main>
  );
}
