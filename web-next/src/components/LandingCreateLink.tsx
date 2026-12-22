"use client";

import type { ReactNode } from "react";

import { LandingConnectLink } from "@/components/LandingConnectLink";
import { GET_STARTED_LABEL } from "@/lib/onboardingFlow";

/** "Get started free" (shared GET_STARTED_LABEL; it opens the short quiz, so it never says account): the existing connect / sign-in entry (LandingConnectLink), styled as the page's one primary button. */
export function LandingCreateLink({ className = "", testId, children = GET_STARTED_LABEL }: { className?: string; testId?: string; children?: ReactNode }) {
  return (
    <LandingConnectLink className={`lv2-btn lv2-btn-primary ${className}`.trim()} data-testid={testId}>
      {children}
    </LandingConnectLink>
  );
}
