import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TradeSummaryRow } from "./TradeSummaryRow";

describe("TradeSummaryRow asset avatars", () => {
  it("opens players from the avatars and leaves picks plain", () => {
    render(
      <TradeSummaryRow
        partner="Rivals"
        swapText="A. Brown for a 2027 1st"
        chips={[]}
        send={[{ key: "p1", playerId: "123", name: "A. Brown", position: "WR" }]}
        receive={[{ key: "pk", playerId: null, name: "2027 R1", isPick: true }]}
      />,
    );
    expect(screen.getByRole("button", { name: "Open A. Brown" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /2027 R1/ })).toBeNull();
  });
});
