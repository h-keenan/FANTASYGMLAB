import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TradeCard, TradeListCard } from "@/components/ui/TradeCard";
import { tradeSideLabels } from "@/lib/tradeCard";

const cole = { id: "p1", name: "Cole Hart", position: "WR", team: "SEA", age: 24 };
const sam = { id: "p2", name: "Sam Rivers", position: "RB", team: "DET", age: 25 };
const ty = { id: "p3", name: "Ty Boone", position: "WR", team: "DET", age: 24 };

const get = [{ key: "g1", player: cole, detail: "SEA · Age 24", value: 1700 }];
const send = [
  { key: "s1", player: sam, value: 1000 },
  { key: "s2", player: ty, value: 300 },
];

describe("TradeCard", () => {
  it("puts you get first with its total, then you send, and writes the value line in green", () => {
    render(<TradeCard partner="Harbor Foxes" verdict="Favorable" net={400} get={get} send={send} />);
    expect(screen.getByTestId("trade-card-title")).toHaveTextContent("Good trade for you");
    expect(screen.getByTestId("trade-card-value")).toHaveTextContent("+400 value for you");
    expect(screen.getByTestId("trade-card-value")).toHaveStyle({ color: "var(--color-success)" });
    const sides = screen.getAllByTestId(/^trade-side-you-/);
    expect(sides.map((n) => n.getAttribute("data-side"))).toEqual(["get", "send"]);
    expect(screen.getAllByTestId("trade-side-total").map((n) => n.textContent)).toEqual(["1,700", "1,300"]);
    // Names are never cut: the full name is in the page.
    expect(screen.getByText("Cole Hart")).toBeInTheDocument();
    expect(screen.getByText("Sam Rivers")).toBeInTheDocument();
  });

  it("a loss is muted gray, never red, and zero reads Even value", () => {
    const { rerender } = render(<TradeCard verdict="Slight Overpay" net={-60} get={get} send={send} />);
    expect(screen.getByTestId("trade-card-title")).toHaveTextContent("You pay a bit extra");
    expect(screen.getByTestId("trade-card-value")).toHaveTextContent("-60 value for you");
    expect(screen.getByTestId("trade-card-value")).toHaveStyle({ color: "var(--color-text-muted)" });
    rerender(<TradeCard verdict="Fair" net={0} get={get} send={send} />);
    expect(screen.getByTestId("trade-card-value")).toHaveTextContent("Even value");
  });

  it("leaves out what it does not know: no number, no title for an unknown band", () => {
    render(<TradeCard verdict="Interesting" get={get} send={send} />);
    expect(screen.queryByTestId("trade-card-title")).toBeNull();
    expect(screen.queryByTestId("trade-card-value")).toBeNull();
  });

  it("an offer reads in offer words", () => {
    render(<TradeCard kind="offer" verdict="Slight Overpay" net={-60} get={get} send={send} />);
    expect(screen.getByTestId("trade-card-title")).toHaveTextContent("They offer a bit less");
  });

  it("a deal between other teams names the teams and keeps both labels neutral", () => {
    render(<TradeCard get={get} send={send} labels={tradeSideLabels({ getTeam: "Harbor Foxes", sendTeam: "Granite Lake Otters" }, true)} />);
    expect(screen.getByText("Harbor Foxes got")).toBeInTheDocument();
    expect(screen.getByText("Granite Lake Otters got")).toBeInTheDocument();
    expect(screen.queryByText("You get")).toBeNull();
    const sides = screen.getAllByTestId(/^trade-side-/).filter((n) => n.hasAttribute("data-side"));
    expect(sides.map((n) => n.getAttribute("data-side"))).toEqual(["send", "send"]);
  });

  it("Details opens what the page has behind it", () => {
    render(<TradeCard get={get} send={send} actions={<button>Share trade</button>}>{<p>More about this deal</p>}</TradeCard>);
    expect(screen.queryByText("More about this deal")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("More about this deal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share trade" })).toBeInTheDocument();
  });

  it("draft picks use the same row with a round badge", () => {
    render(<TradeCard get={[{ key: "p", pickLabel: "2027 Round 2", pickDetail: "Draft pick", value: 340 }]} send={send} />);
    expect(screen.getByTestId("trade-pick-row")).toHaveTextContent("2027 Round 2");
    expect(screen.getByTestId("pick-avatar")).toHaveTextContent("R2");
  });
});

describe("TradeListCard", () => {
  it("is one card of rows; a tap opens the full card in place", () => {
    render(
      <TradeListCard
        items={[
          { key: "a", lead: cole, get: ["Cole Hart"], send: ["Sam Rivers", "Ty Boone"], team: "Harbor Foxes", net: 800, card: <div data-testid="opened">full card</div> },
          { key: "b", lead: null, pickLabel: "2027 Round 2", get: ["Max Ellison"], send: ["Sam Rivers"], team: "Pike Street Owls", net: -60, card: <div>other</div> },
        ]}
      />,
    );
    const rows = screen.getAllByTestId("trade-list-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByTestId("trade-list-get")).toHaveTextContent("Get Cole Hart");
    expect(within(rows[0]).getByTestId("trade-list-send")).toHaveTextContent("Send Sam Rivers, Ty Boone");
    expect(within(rows[0]).getByTestId("trade-list-value")).toHaveTextContent("+800");
    expect(within(rows[1]).getByTestId("trade-list-value")).toHaveTextContent("-60");
    expect(screen.queryByTestId("opened")).toBeNull();
    fireEvent.click(within(rows[0]).getByRole("button", { expanded: false }));
    expect(screen.getByTestId("opened")).toBeInTheDocument();
  });
});
