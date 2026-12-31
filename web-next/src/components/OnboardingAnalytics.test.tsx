import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackUse, trackFeatureUse: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }) } };
});
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { OnboardingCards } from "./OnboardingCards";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";

const cont = () => fireEvent.click(screen.getByRole("button", { name: /^(get started|continue|next)$/i }));
const calls = () => trackUse.mock.calls.map(([feature, action, opts]) => ({ feature, action, ...opts.props }));

describe("onboarding funnel analytics", () => {
  beforeEach(() => {
    trackUse.mockClear();
    resetOnboardingAnalytics();
    // The cards remember where a visitor left; each test is a new visitor.
    window.localStorage.clear();
  });

  it("fires step_viewed once per card with its path index, even after re-renders", () => {
    const { rerender } = render(<OnboardingCards onDone={vi.fn()} />);
    rerender(<OnboardingCards onDone={vi.fn()} />);
    cont();
    cont();
    fireEvent.click(screen.getByRole("radio", { name: /advanced/i }));
    cont();
    const viewed = calls().filter((c) => c.action === "step_viewed");
    expect(viewed.map((c) => c.step)).toEqual(["welcome", "sports", "level", "team"]);
    expect(viewed.map((c) => c.step_index)).toEqual([0, 1, 2, 3]);
  });

  it("tracks experience_selected (new|expert), path_selected and completed with only allowlisted fixed props", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    cont();
    cont();
    fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
    cont();
    const all = calls();
    expect(all.find((c) => c.action === "experience_selected")).toMatchObject({ experience: "new" });
    expect(all.find((c) => c.action === "path_selected")).toMatchObject({ experience: "new", step: "level" });
    expect(all.find((c) => c.action === "completed")).toMatchObject({ experience: "new", step: "level", step_index: 2 });
    for (const c of all) {
      expect(Object.keys(c).every((k) => ["feature", "action", "step", "step_index", "experience"].includes(k))).toBe(true);
    }
  });
});
