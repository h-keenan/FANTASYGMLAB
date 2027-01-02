"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { ButtonLink } from "@/components/Button";
import { trackFeatureUse } from "@/lib/analytics";
import { connectSurfaceOf, trackConnectCta } from "@/lib/connectAnalytics";

/**
 * A ButtonLink that counts the click as `seo_cta_clicked` with a fixed snake_case `source_surface`
 * (which page family) and `destination` (which demo or tool). No ids, names or free text. The
 * href itself carries utm_medium=site_cta tags (lib/seasonalLanding.withUtm).
 */
export function TrackedCtaLink({
  surface,
  destination,
  onClick,
  ...rest
}: ComponentProps<typeof ButtonLink> & { surface: string; destination: string }) {
  return (
    <ButtonLink
      {...rest}
      onClick={(event) => {
        trackFeatureUse("seo_cta_clicked", { dedupe: false, props: { source_surface: surface, destination } });
        // One shared count of every way into the connect form, whatever page it started on (lib/connectAnalytics.ts).
        if (destination === "connect_league") trackConnectCta(connectSurfaceOf(surface));
        onClick?.(event);
      }}
    />
  );
}

/**
 * A quiet text link with the same click count as TrackedCtaLink (`seo_cta_clicked`, fixed `source_surface` and `destination`), for the
 * second and third ways in next to one primary button. 44px tall (tap-link), underlined, no button look.
 */
export function TrackedTextLink({
  surface,
  destination,
  onClick,
  className = "",
  ...rest
}: ComponentProps<typeof Link> & { surface: string; destination: string }) {
  return (
    <Link
      {...rest}
      className={`tap-link text-sm font-semibold underline ${className}`.trim()}
      style={{ color: "var(--color-accent)", ...rest.style }}
      onClick={(event) => {
        trackFeatureUse("seo_cta_clicked", { dedupe: false, props: { source_surface: surface, destination } });
        onClick?.(event);
      }}
    />
  );
}
