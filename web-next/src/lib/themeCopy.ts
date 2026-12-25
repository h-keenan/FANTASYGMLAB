/**
 * The theme setting: the three choices, their plain copy, and the default.
 * Byte-identical on web and app (scripts/check_lib_twins.mjs). Dark is the
 * default for anyone who has never picked a theme; Day stays available and Auto
 * follows the device. A saved value only ever comes from a tap on one of these
 * options (or the account's saved choice), so "Auto" is always a real choice.
 */
export type ThemeMode = "light" | "dark" | "auto";

export const DEFAULT_THEME_MODE: ThemeMode = "dark";

export const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; description: string }> = [
  { value: "dark", label: "Night", description: "Always dark. The default" },
  { value: "light", label: "Day", description: "Always light" },
  { value: "auto", label: "Auto", description: "Follow this device's setting" },
];
