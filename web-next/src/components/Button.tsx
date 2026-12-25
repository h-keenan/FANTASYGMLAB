import Link from "next/link";
import { useId } from "react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, Ref } from "react";

/**
 * The one button, five variants. `primary` is dark ink on the cyan accent (never white text on the accent);
 * `secondary` is a quiet outlined button (`accent` turns the outline cyan: "View details", "Share");
 * `ghost` is a text-style action; `danger` is the destructive fill; `premium` is the gold fill with dark ink and a soft
 * pulsing gold glow for EVERY premium-related control (Upgrade, trial CTAs, Manage Billing).
 * `outline` draws `danger` / `premium` as a quiet outlined sibling (Restore purchases) instead of the fill.
 * Replaces the old accentOutline, dangerOutline and premiumOutline variants (design tokens phase 1).
 * `loading` marks an in-flight action (disabled, aria-busy, spinner before the label). A disabled primary falls back to the
 * muted surface so it never reads as live. Pressed feedback is the global press rule (globals.css "Press feedback").
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "premium";

type ButtonLook = { variant?: ButtonVariant; size?: "sm" | "md"; fullWidth?: boolean; outline?: boolean; accent?: boolean };

function outlined(ink: string, disabled: boolean): CSSProperties {
  return {
    background: "transparent",
    color: disabled ? "var(--color-text-muted)" : ink,
    border: `var(--border-width-default) solid ${disabled ? "var(--color-border-strong)" : ink}`,
  };
}

function palette(variant: ButtonVariant, disabled: boolean, outline: boolean, accent: boolean): CSSProperties {
  const muted = "var(--color-text-muted)";
  switch (variant) {
    case "primary":
      return {
        // Disabled = the shared glass-input tint (not an opaque near-black slab), edged by the hairline below.
        background: disabled ? "var(--glass-input-bg)" : "var(--color-accent-strong)",
        // Same cyan gradient (.btn-primary-glass) and dark ink in dark and light.
        color: disabled ? muted : "var(--btn-primary-ink)",
      };
    case "premium":
      if (outline) return outlined("var(--color-premium)", disabled);
      return {
        background: disabled ? "var(--color-surface-muted)" : "var(--color-premium-fill)",
        color: disabled ? muted : "var(--color-on-premium)",
      };
    case "danger":
      if (outline) return outlined("var(--color-danger)", disabled);
      return {
        background: disabled ? "var(--color-surface-muted)" : "var(--color-danger)",
        color: disabled ? muted : "var(--color-on-accent)",
      };
    case "secondary":
      if (accent) return outlined("var(--color-accent)", disabled);
      return {
        // Glass fill + rim (Liquid Glass phase 1); the specular comes from buttonLook.
        background: disabled ? "transparent" : "var(--glass-input-bg)",
        color: disabled ? muted : "var(--color-text-primary)",
        border: "var(--border-width-default) solid var(--color-border-strong)",
      };
    default:
      return { background: "transparent", color: disabled ? muted : "var(--color-accent)" };
  }
}

function buttonLook(
  { variant = "primary", size = "md", fullWidth = false, outline = false, accent = false }: ButtonLook,
  disabled: boolean,
  className: string,
  style?: CSSProperties,
) {
  return {
    className: `${size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"} min-h-[var(--touch-target-min)] inline-flex items-center justify-center font-bold ${fullWidth ? "w-full" : "self-start"} ${variant === "premium" && !outline ? "premium-glow" : ""} ${variant === "primary" && !disabled ? "btn-primary-glass" : ""} ${className}`.trim(),
    style: {
      ...palette(variant, disabled, outline, accent),
      fontWeight: "var(--font-weight-button)",
      borderRadius: "var(--radius-control)",
      cursor: disabled ? "not-allowed" : "pointer",
      // A disabled filled button is a muted fill on a near-black page: without an edge it reads as a loose label
      // ("Find Realistic Trades"). A hairline keeps it a button.
      ...(disabled && (variant === "primary" || variant === "premium" || variant === "danger") ? { boxShadow: "inset 0 0 0 var(--border-width-default) var(--color-border-strong)" } : null),
      // Liquid Glass phase 1: a static top specular on live primary (bright), secondary (glass) and danger fills.
      ...(!disabled && !outline && variant === "primary" ? { boxShadow: "inset 0 1px 0 var(--btn-specular-primary)" } : null),
      ...(!disabled && !outline && variant === "secondary" && !accent ? { boxShadow: "inset 0 1px 0 var(--btn-specular-secondary)" } : null),
      ...(!disabled && !outline && variant === "danger" ? { boxShadow: "inset 0 1px 0 var(--btn-specular-secondary)" } : null),
      // The outlined danger / premium forms already have their own border: no extra hairline.
      ...(outline ? { boxShadow: "none" } : null),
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
  outline,
  accent,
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
  const look = buttonLook({ variant, size, fullWidth, outline, accent }, Boolean(rest.disabled), className, style);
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
  outline,
  accent,
  className = "",
  style,
  href,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & ButtonLook & { href: string }) {
  const look = buttonLook({ variant, size, fullWidth, outline, accent }, false, className, style);
  return <Link href={href} {...look} {...rest} />;
}
