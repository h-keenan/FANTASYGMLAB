import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackUse: (...a: unknown[]) => trackUse(...a) }));

import { FirstLeagueGuide } from "./FirstLeagueGuide";

describe("FirstLeagueGuide", () => {
  beforeEach(() => trackUse.mockClear());

  it("sends viewed once on open", () => {
    render(<FirstLeagueGuide />);
    expect(trackUse).toHaveBeenCalledTimes(1);
    expect(trackUse).toHaveBeenCalledWith("first_league_guide", "viewed");
  });

  it("sends platform_clicked with the platform and swaps the cited steps", () => {
    render(<FirstLeagueGuide />);
    fireEvent.click(screen.getByRole("tab", { name: "ESPN" }));
    expect(trackUse).toHaveBeenLastCalledWith("first_league_guide", "platform_clicked", { props: { platform: "espn" } });
    const links = screen.getByTestId("guide-steps").querySelectorAll("a");
    expect(links.length).toBeGreaterThan(0);
    links.forEach((a) => expect(a.getAttribute("href")).toMatch(/^https:\/\/www\.espn\.com\//));
  });

  it("labels settings as a suggestion and links connect to the connect-league flow", () => {
    render(<FirstLeagueGuide />);
    expect(screen.getByTestId("guide-settings")).toHaveTextContent(/suggestion/i);
    expect(screen.getByTestId("guide-connect")).toHaveAttribute("href", "/connect-league");
    expect(screen.getByText(/regular advanced tools/i)).toBeInTheDocument();
  });

  it("copies the invite message", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<FirstLeagueGuide />);
    fireEvent.click(screen.getByTestId("guide-copy"));
    expect(writeText).toHaveBeenCalledWith(screen.getByTestId("guide-invite-message").textContent);
  });
});
