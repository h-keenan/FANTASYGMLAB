import Link from "next/link";
import { useId } from "react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, Ref } from "react";

/**
 * The one button (approved 2026-12-31). One capsule shape and one height (52, token `--button-height`; `size="sm"` is the compact 44 for
 * rows and cards). `primary` is the main button: a soft top-to-bottom gradient, a light top edge and a quiet glow (`--btn-main-*`, both
 * themes); `secondary` is a quiet outline, `ghost` is text only, `danger` is solid red (Delete and other destructive actions only).
 * The whole look is CSS (globals.css ".btn-plain"): pressed = a slight scale and dim, working = `loading` (disabled, aria-busy, a
 * centred spinner over the label, which stays in the layout so the width never jumps and a screen reader still reads it), disabled =
 * muted with a hairline. Reduced motion drops the scale.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

type ButtonLook = { variant?: ButtonVariant; size?: "sm" | "md"; fullWidth?: boolean; /** Text button that lines up with the text above it ("Back", "See all"): no side padding, still 44 tall. */ flush?: boolean };

/** Class and inline style of the shared button, for the rare link that needs its own click handler (LandingConnectLink). */
export function buttonLook({ variant = "primary", size = "md", fullWidth = false, flush = false }: ButtonLook, className: string, style?: CSSProperties) {
  return {
    className: `btn-plain btn-${variant} ${size === "sm" ? "btn-sm px-3" : "px-5"}${flush ? " btn-flush" : ""} inline-flex items-center justify-center text-center ${fullWidth ? "w-full" : "self-start"} ${className}`.trim(),
    style,
  };
}

export function Button({
  variant,
  size,
  fullWidth,
  flush,
  loading = false,
  loadingLabel,
  disabledReason,
  className = "",
  style,
  type = "button",
  children,
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> &
  ButtonLook & {
    loading?: boolean;
    /** Short words beside the spinner while it works ("Checking Sleeper…"). The button reserves room for them from the start, so its width never changes. Say it in a status region too. */
    loadingLabel?: string;
    /** Why the button is disabled ("Pick one to continue"). Shown as a short line under the button while it is disabled. */
    disabledReason?: string;
    ref?: Ref<HTMLButtonElement>;
  }) {
  const look = buttonLook({ variant, size, fullWidth, flush }, `${loadingLabel ? "btn-stack " : ""}${className}`, style);
  const reasonId = useId();
  const showReason = Boolean(rest.disabled && disabledReason);
  const button = (
    <button
      type={type}
      {...look}
      {...rest}
      // A working button ignores further presses (no double submit) even before the disabled attribute paints.
      onClick={loading ? undefined : onClick}
      disabled={Boolean(rest.disabled) || loading}
      aria-busy={loading || undefined}
      aria-describedby={showReason ? reasonId : rest["aria-describedby"]}
    >
      <span className="btn-label inline-flex items-center justify-center gap-1">{children}</span>
      {loadingLabel ? (
        <span aria-hidden="true" className="btn-working">
          <span className="btn-spinner animate-spin" />
          {loadingLabel}
        </span>
      ) : loading ? (
        <span aria-hidden="true" className="btn-spinner animate-spin" />
      ) : null}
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
  flush,
  className = "",
  style,
  href,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & ButtonLook & { href: string }) {
  const look = buttonLook({ variant, size, fullWidth, flush }, className, style);
  return <Link href={href} {...look} {...rest} />;
}
