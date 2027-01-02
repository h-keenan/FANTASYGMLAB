"use client";

import type { ReactNode } from "react";

import { LandingConnectLink } from "@/components/LandingConnectLink";
import type { ConnectCtaSurface } from "@/lib/connectAnalytics";

/** The landing's "take me back to the field" button, worded the same everywhere it appears (sticky bar, under the plans table). */
export const LANDING_CONNECT_LABEL = "Connect my league, free";

/** The existing connect entry (LandingConnectLink), styled as a primary button. */
export function LandingCreateLink({
  className = "",
  testId,
  surface,
  fullWidth = true,
  children = LANDING_CONNECT_LABEL,
}: {
  className?: string;
  testId?: string;
  surface: ConnectCtaSurface;
  fullWidth?: boolean;
  children?: ReactNode;
}) {
  return (
    <LandingConnectLink variant="primary" fullWidth={fullWidth} surface={surface} className={className} data-testid={testId}>
      {children}
    </LandingConnectLink>
  );
}
