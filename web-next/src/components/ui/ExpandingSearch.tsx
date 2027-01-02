"use client";

import { useEffect, useRef } from "react";

import { Icon } from "@/components/ui/Icon";

/**
 * THE search field of every player list (Module 8): a pill, 44px tall, with a magnifier and, once there is text, a 44px "Clear search"
 * button. `field` keeps it open in the row. Without `field` it is for a crowded control row: collapsed it is a 44px search icon button (so
 * the row's tabs and Filters keep their room); tapped, it fills the row (the parent hides its other controls while `open`) with the same
 * pill and a Close button. A non-empty query stays open. `label` is the spoken name, so a list that also matches NFL teams or schools
 * says so there ("Search players or NFL teams") while the placeholder stays "Search players". Mobile twin: components/ExpandingSearch.tsx.
 */
export function ExpandingSearch({
  value,
  onChange,
  open = true,
  onOpenChange,
  field = false,
  label = "Search players",
  placeholder = "Search players",
  testId,
  autoFocus = false,
}: {
  value: string;
  onChange: (next: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Always the open field, no icon state and no Close button. */
  field?: boolean;
  label?: string;
  placeholder?: string;
  testId?: string;
  /** Focus the field when it mounts (a parent remounts it with a new key to ask for focus). */
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Closing removes the field the focus was in, which would drop focus to the page: put it back on the search button.
  const restoreFocus = useRef(false);
  const expanded = field || open;
  useEffect(() => {
    if (field) {
      if (autoFocus) inputRef.current?.focus();
      return;
    }
    if (open) inputRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [open, field, autoFocus]);
  const close = () => {
    restoreFocus.current = true;
    onChange("");
    onOpenChange?.(false);
  };

  if (!expanded) {
    return (
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        onClick={() => onOpenChange?.(true)}
        className="list-search-icon"
        style={{ color: value ? "var(--color-accent)" : "var(--color-text-secondary)" }}
        data-testid="search-open"
      >
        <Icon name="search" size="md" />
      </button>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2" data-testid={testId ?? "search-expanded"}>
      <div className="list-search">
        <span className="list-search-glyph" aria-hidden="true">
          <Icon name="search" size="md" />
        </span>
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              if (field) {
                if (value) onChange("");
              } else close();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
        />
        {value ? (
          <button
            type="button"
            className="list-search-clear"
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
          >
            <span aria-hidden="true">
              <Icon name="close" size="sm" />
            </span>
          </button>
        ) : null}
      </div>
      {field ? null : (
        <button type="button" onClick={close} className="shrink-0 px-2 text-sm font-bold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)" }}>
          Close
        </button>
      )}
    </div>
  );
}
