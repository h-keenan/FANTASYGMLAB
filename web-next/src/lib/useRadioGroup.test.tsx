import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { useRadioGroup } from "@/lib/useRadioGroup";

function Group({ selectOnMove = true, onPick }: { selectOnMove?: boolean; onPick?: (v: string) => void }) {
  const values = ["a", "b", "c", "d"];
  const [value, setValue] = useState<string | null>(null);
  const radios = useRadioGroup(values.indexOf(value ?? ""), { selectOnMove });
  return (
    <div {...radios.group} aria-label="Pick">
      {values.map((v, i) => (
        <button
          key={v}
          type="button"
          {...radios.item(i)}
          disabled={v === "c"}
          onClick={() => {
            setValue(v);
            onPick?.(v);
          }}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

describe("useRadioGroup", () => {
  it("has one tab stop: the first when nothing is chosen, then the chosen one", () => {
    render(<Group />);
    expect(screen.getByRole("radio", { name: "a" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "b" })).toHaveAttribute("tabindex", "-1");
    fireEvent.click(screen.getByRole("radio", { name: "b" }));
    expect(screen.getByRole("radio", { name: "b" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "a" })).toHaveAttribute("tabindex", "-1");
  });

  it("arrows, Home and End move focus and choose, skipping disabled radios and wrapping", () => {
    render(<Group />);
    const a = screen.getByRole("radio", { name: "a" });
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "b" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "b" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(screen.getByRole("radio", { name: "b" }), { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: "d" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "d" }), { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "a" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "a" }), { key: "End" });
    expect(screen.getByRole("radio", { name: "d" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "d" }), { key: "Home" });
    expect(screen.getByRole("radio", { name: "a" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "a" }), { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "d" })).toHaveFocus();
  });

  it("with selectOnMove false the arrows only move focus", () => {
    const onPick = vi.fn();
    render(<Group selectOnMove={false} onPick={onPick} />);
    const a = screen.getByRole("radio", { name: "a" });
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: "b" })).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("leaves other keys alone", () => {
    render(<Group />);
    const a = screen.getByRole("radio", { name: "a" });
    a.focus();
    const notPrevented = fireEvent.keyDown(a, { key: "x" });
    expect(notPrevented).toBe(true);
    expect(a).toHaveFocus();
  });
});
