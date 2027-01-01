import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageStatusLine } from "@/components/ui/PageStatusLine";

describe("PageStatusLine", () => {
  it("shows the freshness text without making it a live region (it changes every few seconds)", () => {
    const { container } = render(<PageStatusLine freshness="Updated 5s ago" />);
    expect(screen.getByText("Updated 5s ago")).toBeInTheDocument();
    expect(container.querySelector("[aria-live]")).toBeNull();
    expect(container.querySelector('[role="status"], [role="alert"]')).toBeNull();
  });
});
