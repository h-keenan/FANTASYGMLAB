// Twin file: web-next/src/lib/look.ts and mobile/src/lib/look.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// THE two look switches (founder decision 2026-12-27, "Apple dark": plain black and grey like Apple's own apps, a matching
// light version that follows the device). Both are off. Each is read in exactly ONE place, so bringing a look back later is a
// one-line change here, never a per-screen edit:
//   background  "plain" | "ambient"   web components/AppBackground.tsx and app components/AppBackground.tsx. "plain" renders
//                                     nothing, so the page is the flat --color-bg / colors.background.
//   surface     "solid" | "frosted"   web --frost in app/globals.css (the only backdrop-filter value any rule may use) and app
//                                     lib/glass.ts (the only translucent surface values). "solid" is a flat grey card.
//   deskWindow  "solid" | "frosted"   the Desk's panels only (components/desk/DeskWindow.tsx on web and app).
// scripts/check_look.mjs fails any glass, glow, coloured shadow, gradient or small caps label outside those places.

export type BackgroundLook = "plain" | "ambient";
export type SurfaceLook = "solid" | "frosted";

export const LOOK: { background: BackgroundLook; surface: SurfaceLook; deskWindow: SurfaceLook } = {
  background: "plain",
  surface: "solid",
  // The Desk's panels and sheets (DeskWindow). Frosted glass is approved for the Desk only. The app draws it through GlassPanel
  // (iOS blur; solid on Android, under Reduce Transparency, and where blur is unsupported). The web has no literal blur the look
  // guard allows outside its listed files, so web DeskWindow stays solid until the guard lists it.
  deskWindow: "frosted",
};
