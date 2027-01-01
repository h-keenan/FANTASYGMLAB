import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ONBOARDING_FEATURES, OnboardingCarousel } from "./OnboardingCarousel";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }) } };
});

// The signup flow is OnboardingCards (OnboardingCards.test.tsx). This tour is the Account > "Replay the tour" screen only.
describe("OnboardingCarousel (replay tour)", () => {
  it("portals to body and makes the page behind inert while open, restoring it on unmount", () => {
    const page = document.createElement("div");
    document.body.appendChild(page);
    const { unmount } = render(<OnboardingCarousel replay onDone={vi.fn()} />);
    expect(page).toHaveAttribute("inert");
    expect(page).toHaveAttribute("aria-hidden", "true");
    unmount();
    expect(page).not.toHaveAttribute("inert");
    expect(document.querySelector("[data-onboarding-root]")).toBeNull();
    page.remove();
  });

  it("shows only the feature slides, ends with Done, and never saves a preference", () => {
    const onDone = vi.fn();
    render(<OnboardingCarousel replay onDone={onDone} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", String(ONBOARDING_FEATURES.length));
    for (let i = 0; i < ONBOARDING_FEATURES.length - 1; i += 1) fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
  });

  it("Skip leaves in one tap", () => {
    const onDone = vi.fn();
    render(<OnboardingCarousel replay onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("shows a live example card (shared HeroCard and PhotoRow, labeled sample data) instead of a screenshot", () => {
    render(<OnboardingCarousel replay onDone={vi.fn()} />);
    expect(screen.getByRole("progressbar", { name: "Today, 1 of 8" })).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-sample")).toBeInTheDocument();
    expect(screen.getByText("Sample data, not your league")).toBeInTheDocument();
    expect(document.querySelector("img[src*='/onboarding/']")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(ONBOARDING_FEATURES[0].benefit);
  });
});
