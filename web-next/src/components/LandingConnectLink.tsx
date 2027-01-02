"use client";

import { buttonLook, type ButtonVariant } from "@/components/Button";
import { trackConnectCta, type ConnectCtaSurface } from "@/lib/connectAnalytics";
import { LANDING_CONNECT_EVENT } from "@/lib/landingSample";
import { LANDING_USERNAME_ID } from "@/lib/landingHeroField";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

/**
 * A link back to the front page's connect card (the Sleeper username field in the hero, #get-started). It takes the person to the
 * field and puts the cursor in it; the welcome tour is no longer shown first (2027-01-01). It stays a real `#get-started` anchor, so
 * no-JS and crawlers still work. No new auth path: the card is the existing connect flow.
 */
export function LandingConnectLink({
  className,
  variant,
  fullWidth,
  surface,
  children,
  "data-testid": testId,
}: {
  className?: string;
  /** Renders the link as the shared Button of this variant (the landing CTAs). Omit for a plain link. */
  variant?: ButtonVariant;
  fullWidth?: boolean;
  /** Where the link sits, counted when it is used (lib/connectAnalytics.ts). */
  surface: ConnectCtaSurface;
  children: React.ReactNode;
  "data-testid"?: string;
}) {
  const onClick = (event: React.MouseEvent) => {
    event.preventDefault();
    trackConnectCta(surface);
    if (document.getElementById(LANDING_USERNAME_ID)) {
      // The island puts the cursor in the field (and counts the form as seen).
      window.dispatchEvent(new Event(LANDING_CONNECT_EVENT));
    } else {
      document.getElementById("get-started")?.scrollIntoView?.({ behavior: motionSafeScrollBehavior(), block: "start" });
    }
  };

  return (
    <a href="#get-started" {...(variant ? buttonLook({ variant, fullWidth }, className ?? "") : { className })} data-testid={testId} onClick={onClick}>
      {children}
    </a>
  );
}
