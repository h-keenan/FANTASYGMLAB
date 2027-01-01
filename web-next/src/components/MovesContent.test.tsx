import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MovesContent } from "./MovesContent";
import { NflGamesContent } from "./NflGamesContent";

vi.mock("@/components/PageTitle", () => ({ PageTitle: () => null }));

describe("page title rows", () => {
  it("Moves: the refresh icon sits in the title row, not alone on its own line", () => {
    render(<MovesContent moves={null} list={[]} missing refreshFailed={false} saveFailed={false} onRefresh={() => {}} onToggle={() => {}} now={0} />);
    const row = screen.getByTestId("moves-title-row");
    expect(within(row).getByRole("heading", { name: /Moves/ })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Refresh moves" })).toBeInTheDocument();
  });

  it("NFL games: title, week and refresh share one row", () => {
    render(<NflGamesContent games={[]} week={9} refreshFailed={false} onRefresh={() => {}} />);
    const row = screen.getByTestId("nfl-games-title-row");
    expect(within(row).getByText("NFL games")).toBeInTheDocument();
    expect(within(row).getByText("Week 9")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Refresh games" })).toBeInTheDocument();
  });
});
