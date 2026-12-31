import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

import OldFriendLeagueLink from "./page";

it("the old /friends/new link opens the real create page, not Social", () => {
  render(<OldFriendLeagueLink />);
  expect(replace).toHaveBeenCalledWith("/sim-lobby/new");
  expect(replace).not.toHaveBeenCalledWith("/friends");
});
