import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PopupShell } from "@/components/PopupShell";

describe("PopupShell stacking", () => {
  it("renders under <body>, outside a card with a backdrop-filter, so later cards cannot paint over it", () => {
    const { container } = render(
      <div>
        <div data-testid="card" style={{ backdropFilter: "blur(10px)" }}>
          <PopupShell title="Team sheet" onClose={() => {}} ariaLabel="Team sheet">
            <p>sheet body</p>
          </PopupShell>
        </div>
        <div data-testid="later-card" />
      </div>,
    );
    const dialog = screen.getByRole("dialog");
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.closest(".pqv-backdrop")?.parentElement).toBe(document.body);
  });
});
