import type { ReactNode } from "react";

export interface QuickFact {
  label: string;
  value: ReactNode;
  /** A quieter second part after the value ("3 games"). */
  note?: string;
}

/**
 * Facts as one glass card of rows (small label over the value, a thin divider between rows): the quick view's Overview uses it for
 * the Fantasy Sim's "This season" and scouting read, so a single fact is a full-width row, never half of a two-column grid.
 * Mobile twin: QuickFactCard.tsx in the app.
 */
export function QuickFactCard({ facts, testId }: { facts: QuickFact[]; testId?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl className="pqv-facts nested-tile" data-testid={testId}>
      {facts.map((fact) => (
        <div key={fact.label} className="pqv-fact">
          <dt className="pqv-row-label">{fact.label}</dt>
          <dd>
            {fact.value}
            {fact.note ? <span className="pqv-fact-note">{` · ${fact.note}`}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
