"use client";

import type { ReactNode } from "react";

import { LandingConnectLink } from "@/components/LandingConnectLink";

/** "Create free account": the existing connect / sign-in entry (LandingConnectLink), styled as the page's one primary button. */
export function LandingCreateLink({ className = "", testId, children = "Create free account" }: { className?: string; testId?: string; children?: ReactNode }) {
  return (
    <LandingConnectLink className={`lv2-btn lv2-btn-primary ${className}`.trim()} data-testid={testId}>
      {children}
    </LandingConnectLink>
  );
}
