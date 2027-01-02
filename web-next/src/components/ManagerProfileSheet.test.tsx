import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ManagerProfileSheet } from "./ManagerProfileSheet";

vi.mock("@/lib/api", () => ({
  api: { getManagerTendencyDetail: () => new Promise(() => {}), getTeamProfile: () => new Promise(() => {}), getTeamSheet: () => new Promise(() => {}) },
}));

describe("ManagerProfileSheet header", () => {
  it("shows team name, manager name and avatar", () => {
    render(
      <ManagerProfileSheet leagueId="1" rosterId={3} teamName="Big Dogs" ownerName="Zach K" avatarUrl="https://sleepercdn.com/avatars/thumbs/abc" onClose={() => {}} />,
    );
    expect(screen.getByText("Big Dogs")).toBeTruthy();
    expect(screen.getByText("Managed by Zach K")).toBeTruthy();
    // The sheet is portaled to <body>, so look there, not in the render container.
    expect(document.body.querySelector("img")?.getAttribute("src")).toContain("abc");
  });

  it("falls back to the team's own shield, lettered by the team name like every list, without an avatar", () => {
    render(<ManagerProfileSheet leagueId="1" rosterId={3} teamName="Big Dogs" ownerName="Zach K" onClose={() => {}} />);
    expect(screen.getByText("BD")).toBeTruthy();
  });
});
