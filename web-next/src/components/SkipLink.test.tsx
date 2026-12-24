import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SkipLink } from "./SkipLink";

describe("SkipLink", () => {
  it("links to the main content id", () => {
    render(<SkipLink />);
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe("#main-content");
  });
  it("moves focus to the page main", () => {
    render(<><SkipLink /><main data-testid="m">x</main></>);
    fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
    expect(document.activeElement).toBe(screen.getByTestId("m"));
  });
  it("falls back to the route wrapper when a page has no main", () => {
    render(<><SkipLink /><div id="main-content" data-testid="w">x</div></>);
    fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
    expect(document.activeElement).toBe(screen.getByTestId("w"));
  });
});
