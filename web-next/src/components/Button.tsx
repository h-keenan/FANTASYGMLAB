import Link from "next/link";
import { useId } from "react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, Ref } from "react";

/**
 * The one button. `primary` is dark ink on the cyan accent (the pairing
 * ErrorState, Account, Premium, SignIn, AgeGate and Onboarding already used);
 * `secondary` is a quiet outlined button; `ghost` is a text-style action;
 * `danger` / `dangerOutline` are the destructive fill and outline. `loading`
 * marks an in-flight action (disabled, aria-busy, spinner before the label).
 * A disabled primary falls back to the muted surface so it never reads as
 * live. Never put white text on the cyan accent. `premium` is the gold fill
 * with dark ink and a soft pulsing gold glow (the prestige-ring recipe) for
 * EVERY premium-related control (Upgrade, trial CTAs, Manage Billing);
 * `premiumOutline` is its quiet gold-outline sibling (Restore purchases). `accentOutline` is the cyan-outline secondary call to action
 * ("View details", "Share"): the one replacement for hand-rolled square `border: 1px solid var(--color-accent)` buttons (ui consistency audit 4).
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerOutline" | "premium" | "premiumOutline" | "accentOutline";

type ButtonLook = { variant?: ButtonVariant; size?: "sm" | "md"; fullWidth?: boolean };

function palette(variant: ButtonVariant, disabled: boolean): CSSProperties {
  const muted = "var(--color-text-muted)";
  switch (variant) {
    case "primary":
      return {
        // Disabled = the shared glass-input tint (not an opaque near-black slab), edged by the hairline below.
        background: disabled ? "var(--glass-input-bg)" : "var(--color-accent-strong)",
        color: disabled ? muted : "var(--color-on-accent)",
      };
    case "premium":
      return {
        background: disabled ? "var(--color-surface-muted)" : "var(--color-premium-fill)",
        color: disabled ? muted : "var(--color-on-premium)",
      };
    case "premiumOutline":
      return {
        background: "transparent",
        color: disabled ? muted : "var(--color-premium)",
        border: `var(--border-width-default) solid ${disabled ? "var(--color-border-strong)" : "var(--color-premium)"}`,
      };
    case "accentOutline":
      return {
        background: "transparent",
        color: disabled ? muted : "var(--color-accent)",
        border: `var(--border-width-default) solid ${disabled ? "var(--color-border-strong)" : "var(--color-accent)"}`,
      };
    case "danger":
      return {
        background: disabled ? "var(--color-surface-muted)" : "var(--color-danger)",
        color: disabled ? muted : "var(--color-on-accent)",
      };
    case "dangerOutline":
      return {
        background: "transparent",
        color: disabled ? muted : "var(--color-danger)",
        border: `var(--border-width-default) solid ${disabled ? "var(--color-border-strong)" : "var(--color-danger)"}`,
      };
    case "secondary":
      return {
        background: "transparent",
        color: disabled ? muted : "var(--color-text-primary)",
        border: "var(--border-width-default) solid var(--color-border-strong)",
      };
    default:
      return { background: "transparent", color: disabled ? muted : "var(--color-accent)" };
  }
}

function buttonLook(
  { variant = "primary", size = "md", fullWidth = false }: ButtonLook,
  disabled: boolean,
  className: string,
  style?: CSSProperties,
) {
  return {
    className: `${size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"} min-h-[var(--touch-target-min)] inline-flex items-center justify-center font-bold ${fullWidth ? "w-full" : "self-start"} ${variant === "premium" ? "premium-glow" : ""} ${className}`.trim(),
    style: {
      ...palette(variant, disabled),
      fontWeight: "var(--font-weight-button)",
      borderRadius: "var(--radius-control)",
      cursor: disabled ? "not-allowed" : "pointer",
      // A disabled filled button is a muted fill on a near-black page: without an edge it reads as a loose label
      // ("Find Realistic Trades"). A hairline keeps it a button.
      ...(disabled && (variant === "primary" || variant === "premium" || variant === "danger") ? { boxShadow: "inset 0 0 0 var(--border-width-default) var(--color-border-strong)" } : null),
      ...style,
    } as CSSProperties,
  };
}

/** Small ring spinner shown inside a `loading` button (the label stays). */
function ButtonSpinner() {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

export function Button({
  variant,
  size,
  fullWidth,
  loading = false,
  disabledReason,
  className = "",
  style,
  type = "button",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> &
  ButtonLook & {
    loading?: boolean;
    /** Why the button is disabled ("Pick one to continue"). Shown as a short line under the button while it is disabled. */
    disabledReason?: string;
    ref?: Ref<HTMLButtonElement>;
  }) {
  const look = buttonLook({ variant, size, fullWidth }, Boolean(rest.disabled), className, style);
  const reasonId = useId();
  const showReason = Boolean(rest.disabled && disabledReason);
  const button = (
    <button
      type={type}
      {...look}
      {...rest}
      disabled={Boolean(rest.disabled) || loading}
      aria-busy={loading || undefined}
      aria-describedby={showReason ? reasonId : rest["aria-describedby"]}
      style={loading ? { ...look.style, opacity: "var(--opacity-disabled)", cursor: "progress" } : look.style}
    >
      {loading ? <ButtonSpinner /> : null}
      {children}
    </button>
  );
  if (!showReason) return button;
  // The wrapper takes the button's layout role (flex-1 / width) so the reason sits directly under it.
  return (
    <span className={`flex flex-col gap-1 ${fullWidth ? "w-full" : "self-start"} ${className.includes("flex-1") ? "flex-1" : ""}`.trim()}>
      {button}
      <span id={reasonId} className="text-xs text-center" style={{ color: "var(--color-text-muted)" }}>
        {disabledReason}
      </span>
    </span>
  );
}

/** The same button as a navigation link (next/link). */
export function ButtonLink({
  variant,
  size,
  fullWidth,
  className = "",
  style,
  href,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & ButtonLook & { href: string }) {
  const look = buttonLook({ variant, size, fullWidth }, false, className, style);
  return <Link href={href} {...look} {...rest} />;
}
