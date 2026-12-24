import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RoomStrength } from "./MyTeamCompact";

const bar = (position: string, value: number) => ({ position, value, fill: value / 100, median: null, players: 3, callout: null });

describe("RoomStrength fill", () => {
  it("paints each fill with a valid var() position colour, never a bare custom-property name", () => {
    const html = renderToStaticMarkup(<RoomStrength bars={[bar("QB", 70), bar("RB", 76), bar("WR", 82), bar("TE", 82)]} />);
    const fills = html.match(/class="room-bar-fill[^"]*" style="[^"]*"/g) ?? [];
    expect(fills).toHaveLength(4);
    for (const f of fills) {
      expect(f).toMatch(/var\(--color-position-(qb|rb|wr|te)\)/);
      expect(f).not.toMatch(/(?<!var\()--color-position/);
    }
  });
});
