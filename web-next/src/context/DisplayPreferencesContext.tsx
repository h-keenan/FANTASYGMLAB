"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAuth } from "@/context/AuthContext";
import { registerAccountCacheReset } from "@/lib/accountCaches";
import { api } from "@/lib/api";
import {
  COLLEGE_INTEREST_STORAGE_KEY,
  DEFAULT_COLLEGE_INTEREST,
  DEFAULT_DENSITY,
  DEFAULT_THEME_MODE,
  DENSITY_STORAGE_KEY,
  OLED_STORAGE_KEY,
  oledAttribute,
  THEME_STORAGE_KEY,
  normalizeCollegeInterest,
  normalizeDensity,
  normalizeThemeMode,
  themeAttribute,
  type CollegeInterest,
  type ThemeMode,
  type UiDensity,
} from "@/lib/displayPreferences";
import { reconcileChoice, saveChoice, type ChoiceStore } from "@/lib/pendingChoice";
import { userGet, userRemove, userSet } from "@/lib/userStorage";

interface DisplayPreferencesValue {
  density: UiDensity;
  /** True when "why" / explanation copy should render (Guided). */
  showExplanations: boolean;
  setDensity: (density: UiDensity) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  /** True-black background with a dimmer glow; off by default, device-local, dark mode only. */
  oledBlack: boolean;
  setOledBlack: (on: boolean) => void;
  /** "off" hides College Scouting from navigation; the page still works by URL. */
  collegeInterest: CollegeInterest;
  setCollegeInterest: (interest: CollegeInterest) => void;
}

// Components rendered outside the provider (unit tests, isolated pages) get
// the defaults instead of a throw, same as a first-time visitor.
const FALLBACK: DisplayPreferencesValue = {
  density: DEFAULT_DENSITY,
  showExplanations: true,
  setDensity: () => {},
  themeMode: DEFAULT_THEME_MODE,
  setThemeMode: () => {},
  oledBlack: false,
  setOledBlack: () => {},
  collegeInterest: DEFAULT_COLLEGE_INTEREST,
  setCollegeInterest: () => {},
};

// A choice that did not reach the server stays marked "not saved yet" under this account and is saved later (lib/pendingChoice.ts).
const PENDING_DENSITY_KEY = "fgl.display.density-not-saved";
const PENDING_THEME_KEY = "fgl.display.theme-not-saved";

const densityStore: ChoiceStore<UiDensity> = {
  readPending: () => normalizeDensity(userGet(PENDING_DENSITY_KEY)),
  writePending: (value) => userSet(PENDING_DENSITY_KEY, value),
  clearPending: () => userRemove(PENDING_DENSITY_KEY),
  save: (value) => api.updateDevicePreferences({ ui_density: value }),
};

const themeStore: ChoiceStore<ThemeMode> = {
  readPending: () => normalizeThemeMode(userGet(PENDING_THEME_KEY)),
  writePending: (value) => userSet(PENDING_THEME_KEY, value),
  clearPending: () => userRemove(PENDING_THEME_KEY),
  save: (value) => api.updateDevicePreferences({ theme_mode: value }),
};

const DisplayPreferencesContext = createContext<DisplayPreferencesValue | undefined>(undefined);

function readStored<T>(key: string, normalize: (value: unknown) => T | null): T | null {
  try {
    return normalize(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / blocked storage: the choice still applies this session.
  }
}

function applyTheme(mode: ThemeMode) {
  const attribute = themeAttribute(mode);
  if (attribute) document.documentElement.setAttribute("data-theme", attribute);
  else document.documentElement.removeAttribute("data-theme");
}

function applyOled(on: boolean) {
  const attribute = oledAttribute(on);
  if (attribute) document.documentElement.setAttribute("data-oled", attribute);
  else document.documentElement.removeAttribute("data-oled");
}

/**
 * Density, theme and college-interest preferences. Local storage gives an
 * instant read (and powers the pre-paint theme script); density and theme
 * also sync through the durable /v1/preferences store the app uses, so a
 * choice follows the account across devices and platforms. The server
 * reports `theme_mode_set` so an account that never picked a theme
 * stays on the default (Auto, the device's setting) and only a real saved choice is adopted.
 * College interest is per-browser, like the app's.
 */
export function DisplayPreferencesProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const [density, setDensityState] = useState<UiDensity>(DEFAULT_DENSITY);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [oledBlack, setOledBlackState] = useState(false);
  const [collegeInterest, setCollegeInterestState] = useState<CollegeInterest>(DEFAULT_COLLEGE_INTEREST);
  // A choice made this session wins over a GET still in flight.
  const chosen = useRef({ density: false, theme: false });

  useEffect(() => {
    // Local storage is only readable after mount, so state is seeded here
    // rather than in useState initializers (which would mismatch SSR).
    /* eslint-disable react-hooks/set-state-in-effect */
    const storedDensity = readStored(DENSITY_STORAGE_KEY, normalizeDensity);
    if (storedDensity) setDensityState(storedDensity);
    const storedTheme = readStored(THEME_STORAGE_KEY, normalizeThemeMode);
    if (storedTheme) setThemeModeState(storedTheme);
    else applyTheme(DEFAULT_THEME_MODE); // never chose: follow the device
    if (readStored(OLED_STORAGE_KEY, (v) => (v === "on" ? true : null))) {
      setOledBlackState(true);
      applyOled(true);
    }
    const storedCollege = readStored(COLLEGE_INTEREST_STORAGE_KEY, normalizeCollegeInterest);
    if (storedCollege) setCollegeInterestState(storedCollege);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // A choice made while another account was signed in must not hide this account's saved preferences (no reload on a switch).
  useEffect(
    () =>
      registerAccountCacheReset(() => {
        chosen.current = { density: false, theme: false };
      }),
    [],
  );

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    // The server's answer, with any choice not saved yet winning over it (and being sent again now).
    const reconcile = async (serverDensity: UiDensity | null, serverTheme: ThemeMode | null) => {
      const density = await reconcileChoice(densityStore, serverDensity);
      const theme = await reconcileChoice(themeStore, serverTheme);
      if (cancelled) return;
      if (density && !chosen.current.density) {
        setDensityState(density);
        writeStored(DENSITY_STORAGE_KEY, density);
      }
      if (theme && !chosen.current.theme) {
        setThemeModeState(theme);
        writeStored(THEME_STORAGE_KEY, theme);
        applyTheme(theme);
      }
    };
    api
      .getDevicePreferences()
      .then((result) => {
        if (cancelled || !result.ok) return;
        return reconcile(normalizeDensity(result.ui_density), result.theme_mode_set ? normalizeThemeMode(result.theme_mode) : null);
      })
      .catch(() => {
        // Best-effort: a failed read keeps the local value.
      });
    // Back online: anything not saved yet goes now.
    const retry = () => void reconcile(null, null).catch(() => {});
    window.addEventListener("online", retry);
    return () => {
      cancelled = true;
      window.removeEventListener("online", retry);
    };
  }, [userId]);

  const setDensity = useCallback(
    (next: UiDensity) => {
      chosen.current.density = true;
      setDensityState(next);
      writeStored(DENSITY_STORAGE_KEY, next);
      if (userId) void saveChoice(densityStore, next);
    },
    [userId],
  );

  const setThemeMode = useCallback(
    (next: ThemeMode) => {
      chosen.current.theme = true;
      setThemeModeState(next);
      writeStored(THEME_STORAGE_KEY, next);
      applyTheme(next);
      if (userId) void saveChoice(themeStore, next);
    },
    [userId],
  );

  const setOledBlack = useCallback((on: boolean) => {
    setOledBlackState(on);
    writeStored(OLED_STORAGE_KEY, on ? "on" : "off");
    applyOled(on);
  }, []);

  const setCollegeInterest = useCallback((next: CollegeInterest) => {
    setCollegeInterestState(next);
    writeStored(COLLEGE_INTEREST_STORAGE_KEY, next);
  }, []);

  const value = useMemo<DisplayPreferencesValue>(
    () => ({
      density,
      showExplanations: density === "guided",
      setDensity,
      themeMode,
      setThemeMode,
      oledBlack,
      setOledBlack,
      collegeInterest,
      setCollegeInterest,
    }),
    [density, setDensity, themeMode, setThemeMode, oledBlack, setOledBlack, collegeInterest, setCollegeInterest],
  );

  return <DisplayPreferencesContext.Provider value={value}>{children}</DisplayPreferencesContext.Provider>;
}

export function useDisplayPreferences(): DisplayPreferencesValue {
  return useContext(DisplayPreferencesContext) ?? FALLBACK;
}
