import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DesktopSidebar } from "./DesktopSidebar";

const at = vi.hoisted(() => ({ path: "/" }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1", app_metadata: {} } }, loading: false }) }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));

describe("DesktopSidebar on Fantasy Sim's own pages", () => {
  it.each(["/friends", "/friends/add/abc", "/sim-leagues/abc", "/sim-lobby/K7QX2M", "/gm-game"])("keeps Fantasy Sim lit on %s and nothing else", (path) => {
    at.path = path;
    const { container } = render(<DesktopSidebar />);
    expect([...container.querySelectorAll('[aria-current="page"]')].map((el) => el.textContent)).toEqual(["Fantasy Sim"]);
  });

  it("does not light Fantasy Sim on News", () => {
    at.path = "/news";
    render(<DesktopSidebar />);
    expect(screen.getByText("Fantasy Sim").closest("a")).not.toHaveAttribute("aria-current");
  });
});
