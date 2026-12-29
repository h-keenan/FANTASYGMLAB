// Twin file: web-next/src/lib/look.ts and mobile/src/lib/look.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// THE two look switches. Founder decision 2026-12-28, the "combined style": the best of the live look (frosted cards, an animated
// page background) and the newer look (sentence case, no pills for plain text, flat reading text). Each switch is read in exactly
// ONE place, so changing the look is a one-line change here, never a per-screen edit:
//   background  "plain" | "ambient"   web: the aurora/field/sweep layers in app/layout.tsx + globals.css (coridian_'s background);
//                                     app: components/AppBackground.tsx (the same aurora and field lines drawn as vector art, or the plain colour in "plain").
//   surface     "solid" | "frosted"   web --frost in app/globals.css (the only backdrop-filter value any rule may use) and app
//                                     lib/glass.ts (the only translucent surface values). "solid" is a flat grey card.
// scripts/check_look.mjs reads these two values: a kind of decoration (glass, coloured shadow, gradient) is only checked while its
// switch is off, and a glow behind text (text-shadow) is never allowed in either look.

export type BackgroundLook = "plain" | "ambient";
export type SurfaceLook = "solid" | "frosted";

export const LOOK: { background: BackgroundLook; surface: SurfaceLook } = {
  background: "ambient",
  surface: "frosted",
};
