import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const removeSavedLeague = vi.fn();
vi.mock("@/lib/useAppRouter", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({ api: { removeSavedLeague: (id: string) => removeSavedLeague(id) } }));

import { RemoveLeagueAction } from "./RemoveLeagueAction";

beforeEach(() => {
  push.mockReset();
  removeSavedLeague.mockReset();
});

describe("RemoveLeagueAction", () => {
  it("removes nothing until the person confirms in place, then goes Home", async () => {
    removeSavedLeague.mockResolvedValue({ ok: true, reason: "" });
    render(<RemoveLeagueAction leagueId="L1" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove this league" }));
    expect(removeSavedLeague).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Remove this league?" })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    });
    expect(removeSavedLeague).toHaveBeenCalledWith("L1");
    expect(push).toHaveBeenCalledWith("/leagues");
  });

  it("stays put and says so when the removal fails", async () => {
    removeSavedLeague.mockResolvedValue({ ok: false, reason: "not_available" });
    render(<RemoveLeagueAction leagueId="L1" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove this league" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    });
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Could not remove it. Try again.");
  });
});
