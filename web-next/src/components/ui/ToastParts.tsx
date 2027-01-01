"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

import { Icon } from "@/components/ui/Icon";

/** What a short message says about itself. Success shows a check; an error shows its own glyph and never a check. */
export type ToastTone = "info" | "success" | "error";

/** The leading glyph of a toast, or nothing for a plain note. Decorative: the words carry the meaning. */
export function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === "info") return null;
  return (
    <span className="ui-toast-icon" data-tone={tone} data-testid="toast-icon" aria-hidden="true">
      <Icon name={tone === "success" ? "check" : "info"} size="md" />
    </span>
  );
}

/**
 * True once the toast's words take more than one line. A pill (fully round ends) only looks right with a single line; a
 * wrapped message switches to the 20px card radius instead of a bulging capsule. Measured from the text's own height.
 */
export function useToastWrapped(text: RefObject<HTMLElement | null>, message: string): boolean {
  const [wrapped, setWrapped] = useState(false);
  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (!Number.isFinite(line) || line <= 0) return;
      setWrapped(el.getBoundingClientRect().height > line * 1.5);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, message]);
  return wrapped;
}
