"use client";

import { useState, type ReactNode } from "react";
import { ButtonLink } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { SampleLeagueButton } from "@/components/SampleLeagueBanner";
import { CONNECT_MODES, CONNECT_TAB_LABELS, SIM_QUICKSTART_PATH, type ConnectMode } from "@/lib/connectFlow";
import { trackOnboarding } from "@/lib/onboardingAnalytics";
import { noteSimStartSource } from "@/lib/simAnalytics";

/**
 * Tab labels are short on purpose: at 320 to 390px the three tabs share one row, and the long labels ("Try a sample
 * league", "Play Fantasy Sim") pushed the third tab off the right edge of a real iPhone. The panel under the tabs
 * keeps the full wording (CONNECT_MODES.action / blurb). Shared with the app (lib/connectFlow.ts).
 */
export { CONNECT_TAB_LABELS };

/**
 * The onboarding connect step's three ways in: connect a league (default), look around a sample league, or play
 * Fantasy Sim, which needs no league. Sample and Sim reuse the existing routes. Mobile twin: ConnectModeTabs in
 * mobile/src/components/ConnectModeTabs.tsx.
 */
export function ConnectModeTabs({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ConnectMode>("connect");
  const current = CONNECT_MODES.find((m) => m.key === mode) ?? CONNECT_MODES[0];
  return (
    <div className="flex flex-col gap-3" data-testid="connect-mode-tabs">
      <PillRow
        ariaLabel="How to start"
        variant="fill"
        options={CONNECT_MODES.map((m) => ({ label: CONNECT_TAB_LABELS[m.key], value: m.key }))}
        active={mode}
        onSelect={(value) => setMode(value as ConnectMode)}
      />
      {/* The connect form stays mounted (hidden) while another tab shows, so a typed username or id is still there on return. */}
      <div hidden={mode !== "connect"}>{children}</div>
      {mode !== "connect" ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{current.blurb}</p>
          {mode === "sample" ? (
            <SampleLeagueButton surface="connect_step" variant="primary" />
          ) : (
            <ButtonLink
              href={SIM_QUICKSTART_PATH}
              variant="primary"
              fullWidth
              data-testid="sim-quickstart-button"
              onClick={() => {
                noteSimStartSource("onboarding_tab");
                trackOnboarding("sim_selected", { step: "connect", step_index: 2 });
              }}
            >
              {current.action}
            </ButtonLink>
          )}
        </div>
      ) : null}
    </div>
  );
}
