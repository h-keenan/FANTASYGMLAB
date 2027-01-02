"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Money } from "@/components/Money";
import { fitMetaParts, type MetaPart } from "@/lib/playerMetaFit";
import type { FactTone } from "@/lib/playerAnatomy";
import { positionColorVar } from "@/lib/playerPresentation";

const TONE: Record<FactTone, string> = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
};

/**
 * THE sub-line under a player name (docs/ui-patterns.md, "Never ellipsize"): parts leave by the ladder in
 * lib/playerMetaFit.ts (Age, then team, then a bye that is not soon) when the width is short, the projection / status never
 * leave, and whatever is left wraps instead of being cut. The grade drops under the parts when the widest part and the grade do not fit side by side, so it never covers a number. `trailing` (the letter grade tile) rides at the end and is
 * reserved before the parts are fitted. Mobile twin: components/PlayerMetaLine.tsx.
 */
export function PlayerMetaLine({ parts, trailing, trailingPx = 0, fontPx = 13, testId = "row-meta" }: { parts: readonly MetaPart[]; trailing?: ReactNode; trailingPx?: number; fontPx?: number; testId?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      setWidth(el.getBoundingClientRect().width);
      hideLineEndJoints(el);
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shown = fitMetaParts(parts, width, fontPx);
  // Whichever way the line wraps, no " ·" is left hanging at the end of a line: a joint whose next part starts the next line is hidden.
  useLayoutEffect(() => {
    if (ref.current) hideLineEndJoints(ref.current);
  });
  return (
    <span className="flex min-w-0 flex-wrap items-start gap-x-1.5 leading-4" style={{ color: "var(--color-text-secondary)", fontSize: "var(--text-label)" }} data-testid={testId}>
      <span ref={ref} className="flex min-w-min flex-1 flex-wrap" data-testid="row-meta-parts">
        {shown.map((part, i) => {
          const posVar = part.key === "pos" ? positionColorVar(part.position) : undefined;
          const color = part.tone ? TONE[part.tone as FactTone] : posVar ? `var(${posVar})` : part.key === "slot" ? "var(--color-text-secondary)" : undefined;
          const bold = part.key === "pos" || part.key === "slot" || part.tone === "warning" || part.key === "proj";
          return (
            <span key={part.key} className={part.key.startsWith("detail") ? "min-w-0" : "whitespace-nowrap"} data-meta={part.key} style={{ color, fontWeight: bold ? 700 : undefined }}>
              <Money>{part.text}</Money>
              {/* The joint is its own element: a plain trailing space inside a flex item is collapsed (the joint uses non-breaking spaces), which drew "DET ·Age 24". */}
              {i < shown.length - 1 ? <span aria-hidden="true" data-joint="" style={{ color: "var(--color-text-muted)", fontWeight: 400 }}>{"\u00A0\u00B7\u00A0"}</span> : null}
            </span>
          );
        })}
      </span>
      {trailing ? <span className="shrink-0" style={{ minWidth: trailingPx || undefined }}>{trailing}</span> : null}
    </span>
  );
}

/** Hides (keeping its width, so nothing moves) the joint after a part when the next part has wrapped onto a new line. */
function hideLineEndJoints(box: HTMLElement) {
  const items = Array.from(box.querySelectorAll<HTMLElement>(":scope > [data-meta]"));
  items.forEach((item, i) => {
    const joint = item.querySelector<HTMLElement>(":scope > [data-joint]");
    if (!joint) return;
    const next = items[i + 1];
    joint.style.visibility = next && next.offsetTop > item.offsetTop + 2 ? "hidden" : "visible";
  });
}
