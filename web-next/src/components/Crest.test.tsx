import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Crest } from "./Crest";
import { LeagueCrest } from "./LeagueCrest";
import { SimCrest } from "./SimCrest";
import { TeamAvatar } from "./TeamAvatar";
import { FriendCrest } from "./friends/FriendCrest";
import { CREST_PALETTE, crestColor } from "@/lib/simCrest";

const fill = (el: Element) => el.querySelector("path[fill]:not([fill=none])")?.getAttribute("fill");

describe("one crest family", () => {
  it("a team is a shield, a league a rounded square, a person a circle", () => {
    const { container } = render(<><Crest kind="team" name="Granite Lake Otters" /><Crest kind="league" name="Work League" /><Crest kind="person" name="copperkid" /></>);
    const shapes = [...container.querySelectorAll("svg")].map((s) => s.querySelector("path")?.getAttribute("d"));
    expect(new Set(shapes).size).toBe(3);
    expect(screen.getByTestId("crest-team").getAttribute("data-crest-kind")).toBe("team");
  });

  it("one solid palette fill, a rim and white initials", () => {
    render(<Crest kind="team" name="Granite Lake Otters" size={40} />);
    const svg = screen.getByTestId("crest-team");
    expect(CREST_PALETTE).toContain(fill(svg));
    expect(svg.querySelector("text")?.textContent).toBe("GL");
    expect(svg.querySelector("text")?.getAttribute("fill")).toBe("#ffffff");
    expect(svg.querySelectorAll("path")).toHaveLength(3);
  });

  it("one letter at 20px, always one for a person", () => {
    const { container } = render(<><Crest kind="team" name="Granite Lake Otters" size={20} /><Crest kind="person" name="copperkid" size={64} /></>);
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toEqual(["G", "C"]);
  });

  it("is labelled only when asked", () => {
    const { container, rerender } = render(<SimCrest name="Night Owls" />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    rerender(<SimCrest name="Night Owls" label />);
    expect(screen.getByRole("img", { name: "Night Owls emblem" })).toBeInTheDocument();
  });

  // Changed with the one-colour crest: a person's colour comes from the username alone (the same as a leaderboard or Daily row), not from the server's crest seed.
  it("a friend is a person circle coloured by the username, lettered by the username", () => {
    render(<FriendCrest person={{ username: "copperkid", crest_seed: "seed-77" }} />);
    const svg = screen.getByTestId("crest-person");
    expect(fill(svg)).toBe(crestColor("copperkid"));
    expect(svg.querySelector("text")?.textContent).toBe("C");
  });

  it("a league with an avatar keeps the picture, without one it is the league crest", () => {
    const { container, rerender } = render(<LeagueCrest leagueId="901" name="Work League" avatarUrl="https://cdn.example/a.png" />);
    expect(container.querySelector("img")).not.toBeNull();
    rerender(<LeagueCrest leagueId="901" name="Work League" />);
    expect(screen.getByTestId("crest-league")).toBeInTheDocument();
  });

  it("a real team picture stays a picture; a team without one gets the team shield", () => {
    const { container, rerender } = render(<TeamAvatar name="Harbor Foxes" avatarUrl="https://cdn.example/t.png" />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    rerender(<TeamAvatar name="Harbor Foxes" avatarUrl={null} />);
    expect(screen.getByTestId("crest-team").querySelector("text")?.textContent).toBe("HF");
    rerender(<TeamAvatar name={null} />);
    expect(screen.getByTestId("crest-team").querySelector("text")?.textContent).toBe("?");
  });
});
