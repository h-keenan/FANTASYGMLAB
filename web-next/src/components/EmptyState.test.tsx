import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("is a title and one line with no icon and no button when there is no next step", () => {
    render(<EmptyState title="No trade offers" subtitle="When a team sends you one, it shows here." />);
    const card = screen.getByTestId("empty-state");
    expect(card).toHaveTextContent("No trade offers");
    expect(card.querySelector("svg")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows one button for a real next step, main by default and outlined when secondary", () => {
    const onAction = vi.fn();
    const { rerender } = render(<EmptyState title="No trade offers" actionLabel="Find a trade" onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Find a trade" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Find a trade" })).toHaveClass("btn-primary");
    rerender(<EmptyState title="You don't follow any prospects" actionLabel="See all prospects" actionVariant="secondary" onAction={onAction} />);
    expect(screen.getByRole("button", { name: "See all prospects" })).toHaveClass("btn-secondary");
  });
});
