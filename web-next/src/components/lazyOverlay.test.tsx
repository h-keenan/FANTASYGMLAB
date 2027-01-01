import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lazyOverlay } from "@/components/lazyOverlay";
import { OFFLINE_ERROR_MESSAGE } from "@/lib/badDayCopy";

type Props = { open: boolean; onClose: () => void };
const Panel = ({ open }: Props) => (open ? <p>Panel is open</p> : null);

function page(load: () => Promise<typeof Panel>) {
  const Overlay = lazyOverlay<Props>(load, (p) => p.onClose());
  return function Page() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open</button>
        <span>{open ? "waiting" : "closed"}</span>
        <Overlay open={open} onClose={() => setOpen(false)} />
      </>
    );
  };
}

afterEach(() => vi.restoreAllMocks());

describe("lazyOverlay", () => {
  it("asks for the code only once it is opened", async () => {
    const load = vi.fn().mockResolvedValue(Panel);
    const Page = page(load);
    render(<Page />);
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Open"));
    expect(await screen.findByText("Panel is open")).toBeTruthy();
  });

  it("closes, says why, and works on the next tap when the download fails", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(Panel);
    const Page = page(load);
    render(<Page />);
    fireEvent.click(screen.getByText("Open"));
    expect(await screen.findByText(OFFLINE_ERROR_MESSAGE)).toBeTruthy();
    await waitFor(() => expect(screen.getByText("closed")).toBeTruthy());
    fireEvent.click(screen.getByText("Open"));
    expect(await screen.findByText("Panel is open")).toBeTruthy();
  });
});
