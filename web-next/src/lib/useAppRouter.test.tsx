import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { installOverlayHistory } from "@/lib/overlayHistory";
import { overlayStack } from "@/lib/overlayStack";
import { useRouter } from "@/lib/useAppRouter";
import { useOverlay } from "@/lib/useOverlay";

const push = vi.fn();
const replace = vi.fn();
const router = { push, replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Popup({ onClose, leave }: { onClose: () => void; leave: (r: ReturnType<typeof useRouter>) => void }) {
  const r = useRouter();
  useOverlay({ title: "Person", onClose });
  return (
    <>
      <button onClick={() => { onClose(); leave(r); }}>Close then go</button>
      <button onClick={() => { leave(r); onClose(); }}>Go then close</button>
      <button onClick={onClose}>Just close</button>
    </>
  );
}

function Page({ leave }: { leave: (r: ReturnType<typeof useRouter>) => void }) {
  const [open, setOpen] = useState(true);
  return open ? <Popup onClose={() => setOpen(false)} leave={leave} /> : null;
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("a button that closes its pop-up and opens a page", () => {
  beforeEach(() => vi.clearAllMocks());

  const tap = async (label: string, leave: (r: ReturnType<typeof useRouter>) => void) => {
    const history = installOverlayHistory(overlayStack);
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const view = render(<Page leave={leave} />);
    await flush();
    fireEvent.click(screen.getByText(label));
    await flush();
    const steps = go.mock.calls.length;
    view.unmount();
    await flush();
    history.dispose();
    go.mockRestore();
    return steps;
  };

  it("never steps the browser back over the page it asked for, in either order", async () => {
    expect(await tap("Close then go", (r) => r.push("/trades"))).toBe(0);
    expect(await tap("Go then close", (r) => r.push("/trades"))).toBe(0);
    expect(await tap("Close then go", (r) => r.replace("/trades"))).toBe(0);
    expect(push).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledWith("/trades");
  });

  it("still takes its own history entry back when the pop-up is only closed", async () => {
    expect(await tap("Just close", () => {})).toBe(1);
  });
});
