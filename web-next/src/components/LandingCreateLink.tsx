"use client";

import type { ReactNode } from "react";

import { LandingConnectLink } from "@/components/LandingConnectLink";

/** The landing's one primary action, worded the same everywhere on the page. */
export const LANDING_CONNECT_LABEL = "Connect my league, free";

/** The existing connect entry (LandingConnectLink), styled as the page's one primary button. */
export function LandingCreateLink({ className = "", testId, children = LANDING_CONNECT_LABEL }: { className?: string; testId?: string; children?: ReactNode }) {
  return (
    <LandingConnectLink variant="primary" fullWidth className={className} data-testid={testId}>
      {children}
    </LandingConnectLink>
  );
}
