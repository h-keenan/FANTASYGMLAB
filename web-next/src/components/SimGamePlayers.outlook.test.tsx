import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { simPqvSections } from "./SimGamePlayers";
import type { SimGamePlayer } from "@/lib/simGame";

describe("Sim player sheet outlook", () => {
  it("offers Try again after the read fails, and asks again when tapped", () => {
    const retry = vi.fn();
    const player = { id: "p1", name: "Star WR", position: "WR" } as unknown as SimGamePlayer;
    const sections = simPqvSections("g1", player, { data: null, failed: true, retry });
    render(<>{sections.outlook}</>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Close the sheet/)).toBeNull();
  });
});
