import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayerBadge } from "@/components/ui/PlayerBadge";
import { simAccordionRowModel } from "@/lib/simMove";
import { badgeFromTag } from "@/lib/playerBadges";
import { simHeaderTags } from "@/lib/simPlayerSheet";
import { untouchableBuilderNote } from "@/lib/simMySettings";
import type { SimGamePlayer } from "@/lib/simGame";

const MARKED = { id: "p1", name: "Josh Allen", pos: "QB", team: "BUF", untouchable: true } as unknown as SimGamePlayer;
const PLAIN = { id: "p2", name: "Other", pos: "RB", team: "BUF" } as unknown as SimGamePlayer;

describe("the shield for an untouchable player", () => {
  it("is a badge with a shield glyph and the label Untouchable", () => {
    render(<PlayerBadge kind="untouchable" keyable={false} />);
    const badge = screen.getByTestId("player-badge");
    expect(badge).toHaveAttribute("aria-label", "Untouchable");
    expect(badge.querySelector("svg")).not.toBeNull();
  });

  it("rides in the collapsed row's badges for a marked player and not for anyone else", () => {
    expect(simAccordionRowModel(MARKED).badges.map((b) => b.kind)).toContain("untouchable");
    expect(simAccordionRowModel(PLAIN).badges.map((b) => b.kind)).not.toContain("untouchable");
  });

  it("is in the sheet header tags, which draw as the same badge", () => {
    const tag = simHeaderTags(MARKED).find((t) => t.key === "untouchable");
    expect(tag).toBeTruthy();
    expect(badgeFromTag(tag!)).toEqual({ kind: "untouchable" });
  });

  it("is explained in one line over the trade builder", () => {
    expect(untouchableBuilderNote([MARKED, PLAIN])).toBe("1 player is untouchable");
    expect(untouchableBuilderNote([MARKED, MARKED, PLAIN])).toBe("2 players are untouchable");
    expect(untouchableBuilderNote([PLAIN])).toBe("");
  });
});
