import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type MouseEventHandler } from "react";

import { Icon } from "@/components/ui/Icon";
import type { IconName } from "@/lib/iconNames";

type Base = { icon: IconName; label: string };

/**
 * The round icon button (44, token `--round-button`): Back in the welcome steps, the lobby's Settings, story arrows. The close X on a
 * sheet or pop-up is the same look through `SheetCloseButton`. Always named (`label`); press = a slight scale and dim, off under
 * reduced motion (globals.css ".round-btn"). Pass `href` for a link. Twin: mobile/src/components/RoundButton.tsx.
 */
export const RoundButton = forwardRef<HTMLButtonElement, Base & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children">>(
  function RoundButton({ icon, label, className = "", type = "button", ...rest }, ref) {
    return (
      <button ref={ref} type={type} aria-label={label} className={`round-btn ${className}`.trim()} {...rest}>
        <Icon name={icon} size="md" />
      </button>
    );
  },
);

/** The round icon button as a navigation link. */
export function RoundLink({ icon, label, href, className = "", testId, onClick }: Base & { href: string; className?: string; testId?: string; onClick?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <Link href={href} aria-label={label} className={`round-btn ${className}`.trim()} data-testid={testId} onClick={onClick}>
      <Icon name={icon} size="md" />
    </Link>
  );
}
