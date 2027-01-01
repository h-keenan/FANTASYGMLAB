import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import type { IconName } from "@/lib/iconNames";

export type ActionPill = {
  key: string;
  label: string;
  icon: IconName;
  /** A button when `onClick` is given; a link when `href` is given. */
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  ariaPressed?: boolean;
  /** Screen-reader name when it is longer than the visible label ("Invite friends" for "Invite"). */
  ariaLabel?: string;
  testId?: string;
};

/**
 * One row of icon + label pills, 44 tall, sharing the width equally (player pop-up: Watch, Compare, Full page; friends lobby: Invite,
 * Copy code, Chat). Only the actions passed in are drawn, so a page lists what applies. Twin: mobile/src/components/ActionPills.tsx.
 */
export function ActionPills({ pills, label, trailing }: { pills: ActionPill[]; label: string; trailing?: ReactNode }) {
  if (pills.length === 0) return null;
  return (
    <div className="action-pills" role="group" aria-label={label}>
      {pills.map((p) => {
        const inner = (
          <>
            <Icon name={p.icon} size="md" />
            <span>{p.label}</span>
          </>
        );
        return p.href ? (
          <a key={p.key} href={p.href} className="action-pill" aria-label={p.ariaLabel} data-testid={p.testId}>
            {inner}
          </a>
        ) : (
          <button key={p.key} type="button" className="action-pill" onClick={p.onClick} disabled={p.disabled} aria-pressed={p.ariaPressed} aria-label={p.ariaLabel} data-testid={p.testId}>
            {inner}
          </button>
        );
      })}
      {trailing}
    </div>
  );
}
