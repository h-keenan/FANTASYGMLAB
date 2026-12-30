import { fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { overlayStack } from "./overlayStack";
import { useOverlay } from "./useOverlay";

function Popup({ onClose, early = false }: { onClose: () => void; early?: boolean }) {
  const overlay = useOverlay({ title: "Popup", onClose });
  // A layout effect runs before the stack has registered this overlay: the moment a very quick press can land in.
  useLayoutEffect(() => {
    if (early) overlay.closeAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the first commit
  }, []);
  return <button type="button" onClick={overlay.closeAll}>Close</button>;
}

afterEach(() => {
  overlayStack.closeAll();
});

describe("useOverlay closeAll", () => {
  it("closes a pop-up whose X is pressed before the stack knows about it", () => {
    const onClose = vi.fn();
    render(<Popup onClose={onClose} early />);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes a registered pop-up exactly once", () => {
    const onClose = vi.fn();
    render(<Popup onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
