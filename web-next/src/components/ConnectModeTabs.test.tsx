import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackOnboarding = vi.fn();
vi.mock("@/lib/onboardingAnalytics", () => ({ trackOnboarding: (...a: unknown[]) => trackOnboarding(...a) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));

import { CONNECT_TAB_LABELS, ConnectModeTabs } from "@/components/ConnectModeTabs";
import { resetSimAnalytics, takeSimStartSource } from "@/lib/simAnalytics";

describe("ConnectModeTabs", () => {
  beforeEach(() => trackOnboarding.mockClear());

  it("shows the connect form by default", () => {
    render(<ConnectModeTabs><div>connect form</div></ConnectModeTabs>);
    expect(screen.getByText("connect form")).toBeTruthy();
  });

  it("sample tab links to the sample league", () => {
    render(<ConnectModeTabs><div>connect form</div></ConnectModeTabs>);
    fireEvent.click(screen.getByRole("tab", { name: "Sample" }));
    expect(screen.getByTestId("sample-league-button").getAttribute("href")).toBe("/sample-league");
    // Hidden, not removed: whatever was typed in the connect form is still there on return.
    expect(screen.getByText("connect form")).not.toBeVisible();
  });

  it("keeps typed input in the connect form across tab switches", () => {
    render(<ConnectModeTabs><input aria-label="username" /></ConnectModeTabs>);
    fireEvent.change(screen.getByLabelText("username"), { target: { value: "gm_fan" } });
    fireEvent.click(screen.getByRole("tab", { name: "Sample" }));
    fireEvent.click(screen.getByRole("tab", { name: "Connect" }));
    expect(screen.getByLabelText("username")).toHaveValue("gm_fan");
  });

  it("sim tab deep links to the quick start and tracks sim_selected", () => {
    render(<ConnectModeTabs><div>connect form</div></ConnectModeTabs>);
    fireEvent.click(screen.getByRole("tab", { name: "Fantasy Sim" }));
    const link = screen.getByTestId("sim-quickstart-button");
    expect(link.getAttribute("href")).toBe("/gm-game?quickstart=1");
    fireEvent.click(link);
    expect(trackOnboarding).toHaveBeenCalledWith("sim_selected", expect.objectContaining({ step: "connect" }));
  });

  it("tags the next Fantasy Sim start as coming from the onboarding tab", () => {
    resetSimAnalytics();
    render(<ConnectModeTabs><div>connect form</div></ConnectModeTabs>);
    fireEvent.click(screen.getByRole("tab", { name: /fantasy sim/i }));
    fireEvent.click(screen.getByTestId("sim-quickstart-button"));
    expect(takeSimStartSource(true)).toBe("onboarding_tab");
  });

  // Regression: the third tab was clipped ("PLAY F...") on a 390px iPhone because the labels were too long for one row.
  it("renders all three tabs with short labels that fit one row at 320px", () => {
    render(<ConnectModeTabs><div>connect form</div></ConnectModeTabs>);
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Connect", "Sample", "Fantasy Sim"]);
    // Uppercase bold ~8px per character: the row (320 - 32 page padding - track padding) holds about 34 characters.
    expect(Object.values(CONNECT_TAB_LABELS).join("").length).toBeLessThanOrEqual(24);
    for (const label of Object.values(CONNECT_TAB_LABELS)) expect(label.length).toBeLessThanOrEqual(12);
  });
});
