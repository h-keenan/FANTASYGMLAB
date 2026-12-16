import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ToneBadge } from "./ToneBadge";

describe("ToneBadge wrapping", () => {
  it("clones padding and radius onto every wrapped line so a two-word tag is never cut at a line break", () => {
    render(<ToneBadge label="Next-year stashes" color="var(--color-accent)" testId="tag" />);
    expect(screen.getByTestId("tag").className).toContain("box-decoration-clone");
  });

  it("keeps a single-word tag on one line", () => {
    render(<ToneBadge label="Stashes" color="var(--color-accent)" testId="tag" />);
    expect(screen.getByTestId("tag").className).toContain("whitespace-nowrap");
  });
});
