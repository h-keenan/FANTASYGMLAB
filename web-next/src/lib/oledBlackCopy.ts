/**
 * The "OLED black" appearance setting: one label, one description and one glow
 * scale, byte-identical on web and app (scripts/check_lib_twins.mjs). The switch
 * is off by default and device-local. When on, the base stays pure black and the
 * ambient aurora, field lines and sweep are dimmed to this fraction of their
 * normal strength. Day mode ignores it. Web mirrors the scale in globals.css
 * (`--oled-glow`); a unit test pins the two together.
 */
export const OLED_BLACK_LABEL = "OLED black";
export const OLED_BLACK_DESCRIPTION = "Pure black background with a dimmer glow. Dark mode only.";
export const OLED_GLOW_SCALE = 0.3;
