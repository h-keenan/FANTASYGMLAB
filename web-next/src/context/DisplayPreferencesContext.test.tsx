import { readFileSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DisplayPreferencesProvider, useDisplayPreferences } from "./DisplayPreferencesContext";
import { OptionRadioGroup } from "@/components/OptionRadioGroup";
import { resetAccountCaches } from "@/lib/accountCaches";
import { api } from "@/lib/api";
import { applySessionUser, resetUserStorageForTests } from "@/lib/userStorage";
import {
  DENSITY_OPTIONS,
  DENSITY_STORAGE_KEY,
  OLED_STORAGE_KEY,
  DEFAULT_THEME_MODE,
  THEME_BOOT_SCRIPT,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  normalizeDensity,
  normalizeThemeMode,
  themeAttribute,
} from "@/lib/displayPreferences";
import { OLED_GLOW_SCALE } from "@/lib/oledBlackCopy";

const authUser = vi.hoisted(() => ({ id: "user-1" }));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { user: { id: authUser.id } } }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getDevicePreferences: vi.fn(),
      updateDevicePreferences: vi.fn(),
    },
  };
});

function Probe() {
  const { density, showExplanations, themeMode, setThemeMode, setDensity, collegeInterest } = useDisplayPreferences();
  return (
    <div>
      <span data-testid="state">{`${density}|${showExplanations}|${themeMode}|${collegeInterest}`}</span>
      <button onClick={() => setThemeMode("light")}>day</button>
      <button onClick={() => setThemeMode("auto")}>auto</button>
      <button onClick={() => setDensity("compact")}>compact</button>
    </div>
  );
}

function prefs(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    ui_density: "guided",
    theme_mode: "dark",
    theme_mode_set: false,
    experience_level: null,
    experience_goal: null,
    last_league: null,
    ...over,
  } as never;
}

describe("displayPreferences helpers", () => {
  it("normalizes unknown values to null", () => {
    expect(normalizeDensity("compact")).toBe("compact");
    expect(normalizeDensity("tiny")).toBeNull();
    expect(normalizeThemeMode("auto")).toBe("auto");
    expect(normalizeThemeMode(null)).toBeNull();
  });

  it("auto sets no data-theme attribute", () => {
    expect(themeAttribute("auto")).toBeNull();
    expect(themeAttribute("light")).toBe("light");
    expect(themeAttribute("dark")).toBe("dark");
  });

  it("offers the same options the app does", () => {
    expect(DENSITY_OPTIONS.map((o) => o.label)).toEqual(["Guided", "Compact"]);
    expect(THEME_OPTIONS.map((o) => o.label)).toEqual(["Night", "Day", "Auto"]);
  });

  it("boot script applies a stored forced theme before paint and ignores auto", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    document.documentElement.removeAttribute("data-theme");
    window.localStorage.setItem(THEME_STORAGE_KEY, "auto");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("boot script follows the device on every page when no choice is saved, and keeps a saved Auto", () => {
    window.localStorage.clear();
    for (const path of ["/sample-league", "/portfolio", "/"]) {
      window.history.pushState({}, "", path);
      document.documentElement.removeAttribute("data-theme");
      new Function(THEME_BOOT_SCRIPT)();
      expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, "garbage");
    document.documentElement.removeAttribute("data-theme");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    document.documentElement.removeAttribute("data-theme");
    window.localStorage.setItem(THEME_STORAGE_KEY, "auto");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    window.history.pushState({}, "", "/");
  });

  it("defaults to Auto, the device's own setting (coridian_, 2026-12-29)", () => {
    expect(DEFAULT_THEME_MODE).toBe("auto");
  });
});

describe("DisplayPreferencesProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    vi.mocked(api.getDevicePreferences).mockReset();
    vi.mocked(api.updateDevicePreferences).mockReset().mockResolvedValue(prefs());
  });

  it("keeps following the device when the account never picked a theme", async () => {
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs({ ui_density: "compact" }));
    render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("compact|false|auto|on"));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("adopts a theme the account picked elsewhere (the app)", async () => {
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs({ theme_mode: "light", theme_mode_set: true }));
    render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toContain("|light|"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("saves a choice locally, applies it, and syncs it to /v1/preferences", async () => {
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs());
    render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    fireEvent.click(screen.getByText("day"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(api.updateDevicePreferences).toHaveBeenCalledWith({ theme_mode: "light" });
    fireEvent.click(screen.getByText("auto"));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByText("compact"));
    });
    expect(api.updateDevicePreferences).toHaveBeenCalledWith({ ui_density: "compact" });
    expect(window.localStorage.getItem(DENSITY_STORAGE_KEY)).toBe("compact");
    expect(screen.getByTestId("state").textContent).toBe("compact|false|auto|on");
  });
});

describe("a theme that failed to save", () => {
  it("is kept, shown on the next load over the server's older answer, and saved once the network is back", async () => {
    window.localStorage.clear();
    resetUserStorageForTests();
    applySessionUser("user-1");
    authUser.id = "user-1";
    vi.mocked(api.getDevicePreferences).mockReset().mockResolvedValue(prefs({ theme_mode: "dark", theme_mode_set: true }));
    vi.mocked(api.updateDevicePreferences).mockReset().mockRejectedValue(new Error("offline"));
    const first = render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toContain("|dark|"));
    await act(async () => {
      fireEvent.click(screen.getByText("day"));
    });
    expect(api.updateDevicePreferences).toHaveBeenCalledWith({ theme_mode: "light" });
    first.unmount();
    // A later visit: the server still says dark (the save never reached it), the person's Day stays, and it is sent again.
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    vi.mocked(api.updateDevicePreferences).mockReset().mockResolvedValue(prefs({ theme_mode: "light", theme_mode_set: true }));
    render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toContain("|light|"));
    await waitFor(() => expect(api.updateDevicePreferences).toHaveBeenCalledWith({ theme_mode: "light" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    resetUserStorageForTests();
  });
});

describe("account switch", () => {
  it("a choice made by one account does not hide the next account's saved preferences", async () => {
    window.localStorage.clear();
    authUser.id = "user-1";
    vi.mocked(api.updateDevicePreferences).mockReset().mockResolvedValue(prefs());
    vi.mocked(api.getDevicePreferences).mockReset().mockResolvedValue(prefs({ ui_density: "guided" }));
    const view = render(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(api.getDevicePreferences).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText("compact"));
    expect(screen.getByTestId("state").textContent).toMatch(/^compact/);
    // The other account signs in (the app purges per-account state first, then the user id changes).
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs({ ui_density: "guided" }));
    act(() => resetAccountCaches());
    authUser.id = "user-2";
    view.rerender(
      <DisplayPreferencesProvider>
        <Probe />
      </DisplayPreferencesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toMatch(/^guided/));
    authUser.id = "user-1";
  });
});

describe("OptionRadioGroup", () => {
  it("marks the selected option and reports a change", () => {
    const onChange = vi.fn();
    render(<OptionRadioGroup id="x" label="Density" options={DENSITY_OPTIONS} value="guided" onChange={onChange} />);
    expect(screen.getByRole("radio", { name: /Guided/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /Compact/ }));
    expect(onChange).toHaveBeenCalledWith("compact");
  });
});

function OledProbe() {
  const { oledBlack, setOledBlack } = useDisplayPreferences();
  return <button onClick={() => setOledBlack(!oledBlack)}>{`oled-${oledBlack}`}</button>;
}

describe("OLED black", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-oled");
    vi.mocked(api.getDevicePreferences).mockResolvedValue(prefs());
  });

  it("is off by default, then sets data-oled and persists when switched on and off", () => {
    render(
      <DisplayPreferencesProvider>
        <OledProbe />
      </DisplayPreferencesProvider>,
    );
    fireEvent.click(screen.getByText("oled-false"));
    expect(document.documentElement.getAttribute("data-oled")).toBe("on");
    expect(window.localStorage.getItem(OLED_STORAGE_KEY)).toBe("on");
    fireEvent.click(screen.getByText("oled-true"));
    expect(document.documentElement.hasAttribute("data-oled")).toBe(false);
    expect(window.localStorage.getItem(OLED_STORAGE_KEY)).toBe("off");
  });

  it("restores a saved choice on mount", () => {
    window.localStorage.setItem(OLED_STORAGE_KEY, "on");
    render(
      <DisplayPreferencesProvider>
        <OledProbe />
      </DisplayPreferencesProvider>,
    );
    expect(screen.getByText("oled-true")).toBeTruthy();
    expect(document.documentElement.getAttribute("data-oled")).toBe("on");
  });

  it("keeps the CSS glow scale in step with the shared constant", () => {
    const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toContain(`--oled-glow: ${OLED_GLOW_SCALE};`);
  });
});
