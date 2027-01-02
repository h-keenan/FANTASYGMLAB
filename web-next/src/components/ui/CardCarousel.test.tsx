import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CardCarousel } from "./CardCarousel";
import { railIndex, railPosition } from "@/lib/cardRail";

describe("card carousel", () => {
  it("counts the card in view, and the last one at the end of the row", () => {
    expect([railIndex(0, 300, 3, 590), railIndex(160, 300, 3, 590), railIndex(590, 300, 3, 590), railIndex(50, 0, 3, 0)]).toEqual([0, 1, 2, 0]);
    expect(railPosition(0, 3)).toBe("1 of 3");
  });
  it("is as tall as the card in view", () => {
    const heights = [100, 240, 120];
    render(<CardCarousel label="Key decisions">{heights.map((h) => <article key={h}>{h}</article>)}</CardCarousel>);
    const rail = screen.getByTestId("card-carousel");
    Array.from(rail.children).forEach((el, i) => {
      Object.defineProperty(el, "offsetHeight", { value: heights[i] });
      Object.defineProperty(el, "offsetLeft", { value: i * 300 });
    });
    Object.defineProperty(rail, "scrollWidth", { value: 900 });
    Object.defineProperty(rail, "clientWidth", { value: 310 });
    Object.defineProperty(rail, "scrollLeft", { value: 300, writable: true });
    fireEvent.scroll(rail);
    expect(rail.style.getPropertyValue("--carousel-height")).toBe("240px");
    expect(screen.getByTestId("carousel-position")).toHaveTextContent("2 of 3");
  });
  it("shows no count for a single card", () => {
    render(<CardCarousel label="Key decisions"><p>One</p></CardCarousel>);
    expect(screen.queryByTestId("carousel-position")).toBeNull();
  });
});
