import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
    const ask = screen.getByRole("dialog", { name: "Remove this league?" });
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    });
    expect(removeSavedLeague).toHaveBeenCalledWith("L1");
    expect(push).toHaveBeenCalledWith("/leagues");
  });

  it("stays put and says so when the removal fails", async () => {
    removeSavedLeague.mockResolvedValue({ ok: false, reason: "not_available" });
    render(<RemoveLeagueAction leagueId="L1" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove this league" }));
    const ask = screen.getByRole("dialog", { name: "Remove this league?" });
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    });
    expect(push).not.toHaveBeenCalled();
    // An error keeps the pop-up open, says so, and offers Try again.
    expect(within(screen.getByRole("dialog", { name: "Remove this league?" })).getByRole("alert")).toHaveTextContent("Could not remove it. Try again.");
  });
});
