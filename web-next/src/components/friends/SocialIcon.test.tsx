import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SocialIcon } from "./SocialIcon";
import { resetSharedCount } from "./useFriends";

const at = vi.hoisted(() => ({ path: "/gm-game", search: "", count: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useParams: () => ({}), useSearchParams: () => new URLSearchParams(at.search) }));
vi.mock("@/lib/api", () => ({ api: { getFriendsCount: at.count } }));

const show = () => render(<SocialIcon style={{}} />);

describe("the people icon in the header", () => {
  beforeEach(() => {
    resetSharedCount();
    at.count.mockReset();
    Object.assign(at, { path: "/gm-game", search: "" });
  });

  it("shows one number for requests, invites and unread chat, and keeps the page's league in its link", async () => {
    at.count.mockResolvedValue({ ok: true, count: 2, chat_unread: 3, total: 5 });
    Object.assign(at, { path: "/news", search: "league=L1&name=Corner%20Booth" });
    show();
    expect(await screen.findByTestId("social-count")).toHaveTextContent("5");
    expect(screen.getByTestId("social-icon")).toHaveAttribute("href", "/friends?league=L1&name=Corner+Booth");
  });

  it("opens on Chats when only chat is waiting", async () => {
    at.count.mockResolvedValue({ ok: true, count: 0, chat_unread: 3, total: 3 });
    show();
    expect(await screen.findByTestId("social-icon")).toHaveAttribute("href", "/friends?tab=chats&sim=home");
  });

  it("has no number when nothing is waiting", async () => {
    at.count.mockResolvedValue({ ok: true, count: 0, chat_unread: 0, total: 0 });
    show();
    expect(await screen.findByTestId("social-icon")).toHaveAttribute("href", "/friends?sim=home");
    expect(screen.queryByTestId("social-count")).toBeNull();
  });

  it("is not there at all while friends is off", async () => {
    at.count.mockRejectedValue(Object.assign(new Error("x"), { status: 404 }));
    show();
    await waitFor(() => expect(at.count).toHaveBeenCalled());
    expect(screen.queryByTestId("social-icon")).toBeNull();
  });
});
