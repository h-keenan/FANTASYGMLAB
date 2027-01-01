"use client";

import { useState, type ComponentPropsWithRef, type SelectHTMLAttributes } from "react";

/**
 * The one text input and select: `.glass-input` look, `--radius-control`,
 * 44px minimum height and the global focus ring. `invalid` swaps the border
 * to the danger lane and sets aria-invalid. Label it with a wrapping <label>
 * or aria-label as before; this only owns the control's look.
 */
const controlStyle = (invalid: boolean | undefined) => ({
  minHeight: "var(--control-min-height)",
  color: "var(--color-text-primary)",
  ...(invalid ? { borderColor: "var(--color-danger)" } : {}),
});

export function Input({
  invalid,
  className = "",
  style,
  ...rest
}: ComponentPropsWithRef<"input"> & { invalid?: boolean }) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={`glass-input px-3 text-sm ${className}`.trim()}
      style={{ ...controlStyle(invalid), ...style }}
      {...rest}
    />
  );
}

/** A password field with Show / Hide, so a typo is seen before it is sent. `label` names the field for screen readers. */
export function PasswordInput({ label, style, ...rest }: Omit<ComponentPropsWithRef<"input">, "type"> & { label: string; invalid?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...rest} type={shown ? "text" : "password"} aria-label={label} autoCapitalize="none" spellCheck={false} style={{ width: "100%", paddingRight: "4.25rem", ...style }} />
      <button
        type="button"
        aria-label={shown ? "Hide password" : "Show password"}
        onClick={() => setShown((now) => !now)}
        className="absolute inset-y-0 right-0 text-sm font-semibold"
        style={{ minWidth: "4rem", minHeight: "var(--touch-target-min)", background: "transparent", border: 0, color: "var(--color-accent)", cursor: "pointer" }}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}

export function Select({
  invalid,
  className = "",
  style,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select
      aria-invalid={invalid || undefined}
      className={`glass-input px-3 text-sm ${className}`.trim()}
      style={{ ...controlStyle(invalid), ...style }}
      {...rest}
    />
  );
}
