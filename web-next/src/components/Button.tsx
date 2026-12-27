import Link from "next/link";
import { useId } from "react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, Ref } from "react";

/**
 * The one button. Four looks, one height (48px) and one radius (10px), no gradient, glow or pill:
 * `primary` is dark ink on solid cyan (at most one per card or screen), `secondary` is a plain outline,
 * `ghost` is the text-only button, `danger` is solid red (Delete and other destructive actions only).
 * `loading` marks an in-flight action (disabled, aria-busy, spinner before the label). A disabled filled button
 * falls back to the muted surface so it never reads as live. Pressed = a slightly darker fill (globals.css
 * ".btn-plain:active"). `size="sm"` only trims the side padding and label size, never the height.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

type ButtonLook = { variant?: ButtonVariant; size?: "sm" | "md"; fullWidth?: boolean };

function palette(variant: ButtonVariant, disabled: boolean): CSSProperties {
  const muted = "var(--color-text-muted)";
  switch (variant) {
    case "primary":
      return {
        background: disabled ? "var(--glass-input-bg)" : "var(--color-accent-strong)",
        color: disabled ? muted : "var(--btn-primary-ink)",
      };
    case "danger":
      return {
        background: disabled ? "var(--color-surface-muted)" : "var(--color-danger-strong)",
        color: disabled ? muted : "var(--color-on-accent)",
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

/** Class and inline style of the shared button, for the rare link that needs its own click handler (LandingConnectLink). */
export function buttonLook({ variant = "primary", size = "md", fullWidth = false }: ButtonLook, disabled: boolean, className: string, style?: CSSProperties) {
  return {
    className: `btn-plain btn-${variant} ${size === "sm" ? "px-3 text-xs" : "px-4 text-sm"} min-h-[var(--button-height)] inline-flex items-center justify-center text-center font-bold ${fullWidth ? "w-full" : "self-start"} ${className}`.trim(),
    style: {
      ...palette(variant, disabled),
      fontWeight: "var(--font-weight-button)",
      borderRadius: "var(--radius-button)",
      cursor: disabled ? "not-allowed" : "pointer",
      // A disabled filled button is a muted fill on a near-black page: without an edge it reads as a loose label.
      ...(disabled && (variant === "primary" || variant === "danger") ? { boxShadow: "inset 0 0 0 var(--border-width-default) var(--color-border-strong)" } : null),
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
