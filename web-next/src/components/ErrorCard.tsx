import type { ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { EmptyStateGlyph, StateIconRing } from "@/components/EmptyState";
import { HelpLink } from "@/components/HelpLink";
import type { SupportContext } from "@/lib/support";

/**
 * The one "couldn't load" layout (mobile twin: components/ErrorState.tsx): a warning icon ring, a bold line that says in
 * plain words what could not be loaded, an optional smaller line with the cause, ONE action button (Try again, or the
 * next step such as reconnecting) and, where a page has it, the "Something wrong? Tell us" link. ErrorState and the
 * route-level crash screen (app/error.tsx) both render this, so every failure reads the same.
 */
export function ErrorCard({
  title,
  body,
  extra,
  actionLabel,
  onAction,
  help,
  testId = "error-state",
}: {
  title: string;
  body?: string | null;
  /** Anything that belongs under the cause line (a Details disclosure, a reference id). */
  extra?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  /** Where the Tell us link should say the person was; omit for no link. */
  help?: SupportContext;
  testId?: string;
}) {
  return (
    <AccentCard accent="var(--color-warning)" as="div">
      <div className="flex items-start gap-3" data-testid={testId}>
        <StateIconRing accent="var(--color-warning)">
          <EmptyStateGlyph name="alert" />
        </StateIconRing>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <div role="alert" className="flex min-w-0 flex-col gap-1">
            <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
              {title}
            </p>
            {body ? (
              <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                {body}
              </p>
            ) : null}
          </div>
          {extra}
          {actionLabel && onAction ? (
            <Button size="sm" onClick={onAction} className="mt-2">
              {actionLabel}
            </Button>
          ) : null}
          {help ? <HelpLink context={help} className="mt-1" /> : null}
        </div>
      </div>
    </AccentCard>
  );
}
