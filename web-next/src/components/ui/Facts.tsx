import type { ReactNode } from "react";

import { glueFacts } from "@/lib/textGlue";

/**
 * A line of short facts ("Rank 2 · W3 · 700.0 PF") that wraps between facts and never leaves a middle dot at the end or the start of a
 * line. Each fact after the first draws its own dot in the space before it, and a fact that lands first on a line has that dot pushed out
 * of the box and clipped (`.facts` / `.fact` in ui.css). The separator text stays in the page for screen readers and copy (sr-only), so the
 * text content reads exactly as the plain " · " line did. A fact of up to 16 characters keeps its spaces (lib/textGlue.ts). Mobile twin:
 * `glueFacts` in the same file (React Native cannot clip a dot, so there the separator stays glued to its facts).
 */
export function FactList({ items, className = "" }: { items: ReadonlyArray<{ key: string; node: ReactNode }>; className?: string }) {
  return (
    <span className={`facts ${className}`.trim()}>
      {items.map((item, i) => (
        <span key={item.key} className="fact" data-dot={i > 0 ? "" : undefined}>
          {i > 0 ? <span className="sr-only">{" · "}</span> : null}
          {item.node}
        </span>
      ))}
    </span>
  );
}

export function Facts({ text, joinHyphens = false, className }: { text: string; joinHyphens?: boolean; className?: string }) {
  const pieces = text.split(" · ");
  if (pieces.length < 2) return <>{glueFacts(text, joinHyphens)}</>;
  return <FactList className={className} items={pieces.map((piece, i) => ({ key: `${i}:${piece}`, node: glueFacts(piece, joinHyphens) }))} />;
}
