import type { Metadata } from "next";

import { BRAND_NAME } from "@/lib/brand";
import { PAGE_TITLE_BY_SEGMENT } from "@/lib/navDestinations";

/**
 * Tab / history / bookmark title for an in-app route segment ("Waivers ·
 * FantasyDesk"). The in-app pages are client components, so the title comes
 * from a tiny server layout per segment; the label is the same one the header
 * and nav use (PAGE_TITLE_BY_SEGMENT) so the three can never drift apart.
 * Not a root-layout title template on purpose: the public SEO pages set their
 * own full titles and must not get a second brand suffix.
 */
export function pageMetadata(segment: string, options: { signedInOnly?: boolean } = {}): Metadata {
  const label = PAGE_TITLE_BY_SEGMENT[segment];
  return {
    title: label ? `${label} · ${BRAND_NAME}` : BRAND_NAME,
    // A signed-in-only page is a sign-in screen to a crawler: keep it out of search (it stays crawlable so the tag is seen).
    ...(options.signedInOnly ? { robots: { index: false, follow: false } } : {}),
  };
}

/**
 * A title for a page that is not a menu destination (a sub-page of a section, a sign-in-only tool): "Lineup · FantasyDesk".
 * Same shape as `pageMetadata`, but the words are given here instead of looked up in PAGE_TITLE_BY_SEGMENT, which also feeds the
 * visible header (adding a row there would change the header). Only the title: descriptions, canonical URLs and indexing stay
 * with the layout above, which Next.js merges in. scripts/check_web_a11y.mjs fails a route that has no title of its own.
 */
export function titleMetadata(title: string): Metadata {
  return { title: `${title} · ${BRAND_NAME}` };
}
