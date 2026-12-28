/**
 * Display preferences shared by the Account page and the rest of the web
 * app: density (Guided/Compact), theme (Night/Day/Auto) and the college
 * football interest switch. Mirrors the app (mobile DensityContext,
 * ThemeModeContext, CollegeInterestContext and the MoreScreen option
 * copy), and density/theme use the same durable /v1/preferences fields
 * (ui_density, theme_mode), so a choice made in one place follows the
 * account to the other. Pure TS, no DOM access.
 */

import { DEFAULT_THEME_MODE, THEME_OPTIONS, type ThemeMode } from "./themeCopy";

export { DEFAULT_THEME_MODE, THEME_OPTIONS };
export type { ThemeMode };

export type UiDensity = "guided" | "compact";
export type CollegeInterest = "on" | "off";

export const DENSITY_STORAGE_KEY = "fgl:ui-density";
export const THEME_STORAGE_KEY = "fgl:theme-mode";
export const OLED_STORAGE_KEY = "fgl:oled-black";
export const COLLEGE_INTEREST_STORAGE_KEY = "fgl:college-football-interest-web";

export const DEFAULT_DENSITY: UiDensity = "guided";
/** Web already showed College Scouting everywhere; "on" keeps that. */
export const DEFAULT_COLLEGE_INTEREST: CollegeInterest = "on";

/** Same labels and descriptions as mobile MoreScreen's DENSITY_OPTIONS. */
export const DENSITY_OPTIONS: Array<{ value: UiDensity; label: string; description: string }> = [
  { value: "guided", label: "Guided", description: "Show the reasoning behind every recommendation" },
  { value: "compact", label: "Compact", description: "Just the calls, hide the explanation text" },
];

export function normalizeDensity(value: unknown): UiDensity | null {
  return value === "guided" || value === "compact" ? value : null;
}

export function normalizeThemeMode(value: unknown): ThemeMode | null {
  return value === "light" || value === "dark" || value === "auto" ? value : null;
}

export function normalizeCollegeInterest(value: unknown): CollegeInterest | null {
  return value === "on" || value === "off" ? value : null;
}

/** The `data-theme` attribute value for a mode: "auto" sets none so the
 * `prefers-color-scheme` rules in globals.css decide. */
export function themeAttribute(mode: ThemeMode): "light" | "dark" | null {
  return mode === "auto" ? null : mode;
}

/**
 * Runs in <head> before first paint so a forced Day/Night choice never
 * flashes the system theme. Must stay in sync with THEME_STORAGE_KEY and
 * themeAttribute (a unit test pins both).
 */
/**
 * Runs in <head> before first paint so the theme never flashes the wrong one.
 * A saved Day or Night is applied as is, a saved Auto sets nothing (the
 * `prefers-color-scheme` rules decide), and no saved choice, or an unreadable
 * one, opens dark. Must stay in sync with THEME_STORAGE_KEY, themeAttribute and
 * DEFAULT_THEME_MODE (a unit test pins them). The CSP hash of this script is
 * computed from this string at runtime (BootScripts / lib/csp.ts), so editing it
 * needs no manual hash update.
 */
export const THEME_BOOT_SCRIPT =
  '(function(){try{var t=localStorage.getItem("' +
  THEME_STORAGE_KEY +
  '");var d=document.documentElement;if(t==="light"||t==="dark"){d.setAttribute("data-theme",t)}else if(t!=="auto"){d.setAttribute("data-theme",' +
  JSON.stringify(DEFAULT_THEME_MODE) +
  ')}}catch(e){}})();';

/** The `data-oled` attribute on <html>; globals.css dims the ambient glow in dark mode only. */
export function oledAttribute(on: boolean): "on" | null {
  return on ? "on" : null;
}
