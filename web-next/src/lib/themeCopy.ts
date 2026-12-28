/**
 * The theme setting: the three choices, their plain copy, and the default.
 * Byte-identical on web and app (scripts/check_lib_twins.mjs). The website opens in
 * Night for anyone who has never picked a theme (coridian_, the live look); the app
 * opens on Auto, which follows the phone's light or dark setting (ocyws, 2026-12-27).
 * Night and Day force one look. A saved value only ever comes from a tap on one of
 * these options (or the account's saved choice), so a stored value, including "dark"
 * or "auto", is always a real choice, and the default itself is never stored or uploaded.
 */
export type ThemeMode = "light" | "dark" | "auto";

/** Website default. */
export const DEFAULT_THEME_MODE: ThemeMode = "dark";
/** App default. */
export const APP_DEFAULT_THEME_MODE: ThemeMode = "auto";

export const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; description: string }> = [
  { value: "dark", label: "Night", description: "Always dark" },
  { value: "light", label: "Day", description: "Always light" },
  { value: "auto", label: "Auto", description: "Follow this device's setting" },
];
