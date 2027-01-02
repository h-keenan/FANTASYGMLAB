"use client";

import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { NFL_TEAMS } from "@/lib/onboardingFlow";

/**
 * The one favorite-team picker: all 32 teams as our own helmets with their codes, the chosen one framed. Used by the welcome steps
 * and by Settings, so the two can never look or behave differently. Mobile twin: mobile/src/components/TeamPicker.tsx.
 */
export function TeamPicker({ value, onPick }: { value: string | null; onPick: (code: string) => void }) {
  return (
    <div className="onboarding-team-grid" role="group" aria-label="NFL teams">
      {NFL_TEAMS.map((t) => (
        <button
          key={t.code}
          type="button"
          aria-label={t.name}
          aria-pressed={value === t.code}
          onClick={() => onPick(t.code)}
          className={`onboarding-team${value === t.code ? " onboarding-team--selected" : ""}`}
        >
          <TeamHelmet team={t.code} size={34} />
          <span>{t.code}</span>
        </button>
      ))}
    </div>
  );
}
