import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackFeatureUse = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: (...a: unknown[]) => trackFeatureUse(...a) }));

import { FirstLeagueGuide } from "./FirstLeagueGuide";

describe("FirstLeagueGuide", () => {
  beforeEach(() => trackFeatureUse.mockClear());

  it("sends guide_viewed once on open", () => {
    render(<FirstLeagueGuide />);
    expect(trackFeatureUse).toHaveBeenCalledTimes(1);
    expect(trackFeatureUse.mock.calls[0][0]).toBe("guide_viewed");
  });

  it("keeps Sign in visible and shows all five steps", () => {
    render(<FirstLeagueGuide />);
    expect(screen.getByTestId("guide-signin")).toHaveAttribute("href", "/#get-started");
    for (const k of ["place", "redraft", "create", "people", "connect"]) expect(screen.getByTestId(`guide-step-${k}`)).toBeInTheDocument();
  });

  it("sends guide_step_opened with the step key when a step opens, not when it closes", () => {
    render(<FirstLeagueGuide />);
    fireEvent.click(screen.getByTestId("guide-step-create-toggle"));
    expect(trackFeatureUse).toHaveBeenLastCalledWith("guide_step_opened", { dedupe: false, props: { step: "create" } });
    const calls = trackFeatureUse.mock.calls.length;
    fireEvent.click(screen.getByTestId("guide-step-create-toggle"));
    expect(trackFeatureUse.mock.calls.length).toBe(calls);
    expect(screen.getByTestId("guide-defaults")).toBeInTheDocument();
  });

  it("swaps the cited help page when a site is picked", () => {
    render(<FirstLeagueGuide />);
    fireEvent.click(screen.getByRole("tab", { name: "ESPN" }));
    expect(screen.getByText("ESPN help: Create a League").closest("a")).toHaveAttribute("href", expect.stringMatching(/^https:\/\/support\.espn\.com\//));
  });

  it("connect goes to the connect flow and practice to the sim entry, each tracked", () => {
    render(<FirstLeagueGuide />);
    expect(screen.getByTestId("guide-connect")).toHaveAttribute("href", "/connect-league");
    expect(screen.getByTestId("guide-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
    fireEvent.click(screen.getByTestId("guide-connect"));
    expect(trackFeatureUse.mock.calls.at(-1)?.[0]).toBe("guide_connect_clicked");
    fireEvent.click(screen.getByTestId("guide-practice"));
    expect(trackFeatureUse.mock.calls.at(-1)?.[0]).toBe("guide_practice_clicked");
  });
});
