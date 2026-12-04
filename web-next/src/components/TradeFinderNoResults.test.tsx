import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TradeFinderNoteRow, TradeFinderSummary } from "./TradeFinderNoResults";

describe("Trade Finder trust lines", () => {
  it("says how many partners were checked, with or without a headline, and nothing without a count", () => {
    const { unmount } = render(<TradeFinderSummary search={{ status: "found", found: 2, closest: 0, headline: "2 packages include everything you selected.", partners_checked: 11 }} />);
    expect(screen.getByTestId("trade-finder-summary")).toHaveTextContent("2 packages include everything you selected. · Checked 11 partners");
    unmount();
    const second = render(<TradeFinderSummary search={{ status: "found", found: 1, closest: 0, partners_checked: 1 }} />);
    expect(screen.getByTestId("partners-checked")).toHaveTextContent("Checked 1 partner");
    second.unmount();
    const { container } = render(<TradeFinderSummary search={{ status: "found", found: 1, closest: 0 }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the value gap beside the note label as a Delta, and hides it when missing", () => {
    const { unmount } = render(<TradeFinderNoteRow note={{ stage: "overpay", label: "Overpay", reason: "You would overpay.", value_gap: -1200 }} />);
    expect(screen.getByTestId("value-gap")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("value-gap")).toHaveTextContent("1,200 value");
    unmount();
    render(<TradeFinderNoteRow note={{ stage: "overpay", label: "Overpay", reason: "You would overpay." }} />);
    expect(screen.queryByTestId("value-gap")).toBeNull();
  });
});
