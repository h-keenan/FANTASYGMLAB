import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LandingSimCarousel } from "@/components/LandingSimCarousel";
import { LANDING_SCREEN_SLIDES } from "@/lib/landingContent";

describe("LandingSimCarousel", () => {
  it("renders one figure and one dot per slide with accessibility labels", () => {
    render(<LandingSimCarousel slides={LANDING_SCREEN_SLIDES} label="FantasyDesk screens" />);
    const region = screen.getByRole("region", { name: "FantasyDesk screens" });
    expect(within(region).getAllByRole("figure")).toHaveLength(LANDING_SCREEN_SLIDES.length);
    expect(screen.getAllByTestId("carousel-dot")).toHaveLength(LANDING_SCREEN_SLIDES.length);
    expect(screen.getByRole("button", { name: "Previous screen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next screen" })).toBeTruthy();
  });
});
