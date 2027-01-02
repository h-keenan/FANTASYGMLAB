import type { ReactNode } from "react";

import { Button } from "@/components/Button";
import { HelpLink } from "@/components/HelpLink";
import type { SupportContext } from "@/lib/support";

/**
 * The one "didn't load" layout (mobile twin: components/ErrorState.tsx): the same glass card as EmptyState, a bold line that
 * says in plain words what did not load, an optional quieter line with the cause, ONE action button and, where a page has it,
 * the "Something wrong? Tell us" link. "Try again" is the quiet outline; a step that is not a retry (sign in again, reconnect,
 * choose another league) keeps the main button (`actionVariant="primary"`). `compact` is one row for a single failed module on
 * a page that otherwise loaded: what did not load on the left, a text "Try again" on the right (at least 44px tall, the
 * sentence may wrap), the cause as a small second line. ErrorState renders this, so every failure reads the same.
 */
export function ErrorCard({
  title,
  body,
  extra,
  actionLabel,
  onAction,
  actionVariant = "secondary",
  compact = false,
  help,
  testId = "error-state",
}: {
  title: string;
  body?: string | null;
  /** Anything that belongs under the cause line (a Details disclosure, a reference id). */
  extra?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: "primary" | "secondary";
  compact?: boolean;
  /** Where the Tell us link should say the person was; omit for no link. */
  help?: SupportContext;
  testId?: string;
}) {
  // A one-sentence title drops its full stop, like every other card title.
  const shown = title.endsWith(".") && !title.slice(0, -1).includes(". ") ? title.slice(0, -1) : title;
  if (compact) {
    return (
      <div className="glass-surface flex min-h-11 items-center justify-between gap-3 py-1 pl-4 pr-1" data-testid={testId}>
        <div role="alert" className="flex min-w-0 flex-1 flex-col py-2">
          <p className="text-body-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
            {shown}
          </p>
          {body ? (
            <p className="text-caption" style={{ color: "var(--color-text-secondary)" }}>
              {body}
            </p>
          ) : null}
        </div>
        {actionLabel && onAction ? (
          <Button size="sm" variant="ghost" onClick={onAction} className="shrink-0 self-center">
            {actionLabel}
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="glass-surface flex flex-col items-start gap-1 px-4 py-5" data-testid={testId}>
      <div role="alert" className="flex min-w-0 flex-col gap-1">
        <p className="text-title-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
          {shown}
        </p>
        {body ? (
          <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
            {body}
          </p>
        ) : null}
      </div>
      {extra}
      {actionLabel && onAction ? (
        <Button size="sm" variant={actionVariant} onClick={onAction} className="mt-2">
          {actionLabel}
        </Button>
      ) : null}
      {help ? <HelpLink context={help} className="mt-1" /> : null}
    </div>
  );
}
