import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button, ButtonLink } from "@/components/Button";

describe("plain Button", () => {
  it("uses one height and one radius for every variant, with no glow, gradient or pill", () => {
    const variants = ["primary", "secondary", "ghost", "danger"] as const;
    render(
      <>
        {variants.map((v) => (
          <Button key={v} variant={v}>{`Go ${v}`}</Button>
        ))}
        <ButtonLink href="/x" variant="primary" size="sm">Link</ButtonLink>
      </>,
    );
    const els = [...variants.map((v) => screen.getByRole("button", { name: `Go ${v}` })), screen.getByRole("link", { name: "Link" })];
    for (const el of els) {
      expect(el.className).toContain("min-h-[var(--button-height)]");
      expect(el.style.borderRadius).toBe("var(--radius-button)");
      expect(el.className).not.toMatch(/glow|gradient/);
      expect(el.style.background).not.toMatch(/gradient/);
      expect(el.style.boxShadow).toBe("");
    }
  });

  it("primary is solid cyan, danger is solid red, ghost is text only", () => {
    render(
      <>
        <Button variant="primary">A</Button>
        <Button variant="danger">B</Button>
        <Button variant="ghost">C</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "A" }).style.background).toContain("--color-accent-strong");
    expect(screen.getByRole("button", { name: "B" }).style.background).toContain("--color-danger");
    expect(screen.getByRole("button", { name: "C" }).style.background).toBe("transparent");
  });

  it("disabled buttons are disabled; loading sets aria-busy", () => {
    render(
      <>
        <Button variant="primary" disabled>Off</Button>
        <Button loading>Busy</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Off" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Busy" })).toHaveAttribute("aria-busy", "true");
  });
});
