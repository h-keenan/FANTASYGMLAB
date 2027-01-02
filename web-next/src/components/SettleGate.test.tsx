import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettleGate, SettleSlot } from "@/components/SettleGate";
import { SETTLE_DEADLINE_MS } from "@/lib/settle";
import { useSettleSource } from "@/lib/useSettle";

function Module({ answered, name }: { answered: boolean; name: string }) {
  useSettleSource(answered);
  return <p>{name}</p>;
}

const skeleton = <div role="status" aria-label="Loading Test page" data-testid="skel" />;

describe("SettleGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows the skeleton, then the whole page at once when every module has answered", () => {
    const view = render(
      <SettleGate skeleton={skeleton}>
        <Module answered name="Top" />
        <Module answered={false} name="Late" />
      </SettleGate>,
    );
    expect(screen.getByTestId("skel")).toBeTruthy();
    expect(view.container.querySelector("[data-settled]")?.getAttribute("data-settled")).toBe("false");
    act(() => {
      vi.advanceTimersByTime(5);
    });
    view.rerender(
      <SettleGate skeleton={skeleton}>
        <Module answered name="Top" />
        <Module answered name="Late" />
      </SettleGate>,
    );
    expect(screen.queryByTestId("skel")).toBeNull();
    const body = view.container.querySelector("[data-settled]") as HTMLElement;
    expect(body.getAttribute("data-settled")).toBe("true");
    expect(body.className).toContain("content-reveal");
  });

  it("shows what it has when the deadline passes, and a module still out does not bring the skeleton back", () => {
    const view = render(
      <SettleGate skeleton={skeleton}>
        <Module answered={false} name="Slow" />
      </SettleGate>,
    );
    act(() => {
      vi.advanceTimersByTime(SETTLE_DEADLINE_MS + 10);
    });
    expect(screen.queryByTestId("skel")).toBeNull();
    view.rerender(
      <SettleGate skeleton={skeleton}>
        <Module answered={false} name="Slow" />
      </SettleGate>,
    );
    expect(screen.queryByTestId("skel")).toBeNull();
  });

  it("waits for the page's own sources too", () => {
    const view = render(
      <SettleGate ownAnswered={false} skeleton={skeleton}>
        <Module answered name="Top" />
      </SettleGate>,
    );
    expect(screen.getByTestId("skel")).toBeTruthy();
    view.rerender(
      <SettleGate ownAnswered skeleton={skeleton}>
        <Module answered name="Top" />
      </SettleGate>,
    );
    expect(screen.queryByTestId("skel")).toBeNull();
  });

  it("does not fade a page that was ready at once", () => {
    const view = render(
      <SettleGate skeleton={skeleton}>
        <Module answered name="Top" />
      </SettleGate>,
    );
    expect((view.container.querySelector("[data-settled]") as HTMLElement).className).not.toContain("content-reveal");
  });
});

describe("SettleSlot", () => {
  it("holds its height until answered, then shows the module", () => {
    const view = render(
      <SettleGate skeleton={skeleton} deadlineMs={1}>
        <SettleSlot answered={false} height={96}>
          <p>Real</p>
        </SettleSlot>
      </SettleGate>,
    );
    expect(screen.queryByText("Real")).toBeNull();
    expect((view.container.querySelector(".pqv-skeleton-line") as HTMLElement).style.height).toBe("96px");
    view.rerender(
      <SettleGate skeleton={skeleton} deadlineMs={1}>
        <SettleSlot answered height={96}>
          <p>Real</p>
        </SettleSlot>
      </SettleGate>,
    );
    expect(screen.getByText("Real")).toBeTruthy();
  });
});
