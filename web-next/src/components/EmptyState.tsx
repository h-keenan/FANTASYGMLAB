import type { ReactNode } from "react";

import { Button } from "@/components/Button";
import { HelpLink } from "@/components/HelpLink";

/**
 * The one empty state (mobile twin: components/EmptyState.tsx): a glass card with a bold title that says the fact in plain
 * words, one quieter line for what will show up here or why it is empty and, only when a real next step exists, ONE button
 * under it. No icon. Use it instead of a bare muted `<p>` when a whole list or panel is empty. `centered` stacks and centres
 * the content for a full-width dead screen, `compact` is a shorter card for an empty line inside a page that has more below
 * it, `actionVariant="secondary"` is the quiet outline for a step that only moves around (See all prospects).
 */
export function EmptyState({
  title,
  subtitle,
  actionLabel,
  onAction,
  actionVariant = "primary",
  children,
  centered = false,
  helpTopic,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: "primary" | "secondary";
  children?: ReactNode;
  centered?: boolean;
  /** Adds the shared help link (for empties that may be a bug, not just "nothing yet"). */
  helpTopic?: string;
  /** A short empty line inside a page that has more below it: smaller padding, same look. */
  compact?: boolean;
}) {
  return (
    <div
      className={`glass-surface flex flex-col gap-1 px-4 ${compact ? "py-3" : "py-5"} ${centered ? "items-center text-center" : "items-start"}`}
      data-testid="empty-state"
    >
      <p className="text-title-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
        {title}
      </p>
      {subtitle ? (
        <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
          {subtitle}
        </p>
      ) : null}
      {/* Buttons carry self-start, which beats the column's items-center: in a centered card the row below centers them. */}
      {children ? (centered ? <div className="flex w-full justify-center">{children}</div> : children) : null}
      {actionLabel && onAction ? (
        centered ? (
          <div className="flex w-full justify-center">
            <Button size="sm" variant={actionVariant} onClick={onAction} className="mt-2">
              {actionLabel}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant={actionVariant} onClick={onAction} className="mt-2">
            {actionLabel}
          </Button>
        )
      ) : null}
      {helpTopic ? <HelpLink context={{ topic: helpTopic }} className="mt-1" /> : null}
    </div>
  );
}
