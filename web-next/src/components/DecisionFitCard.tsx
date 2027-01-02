function InsightGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.5" y="9" width="3" height="6.5" rx="1" fill="currentColor" />
      <rect x="7.5" y="5.5" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="12.5" y="2.5" width="3" height="13" rx="1" fill="currentColor" />
    </svg>
  );
}

/** Decision Fit as its own card: icon on the left, accent label, then the
 * backend's one-sentence narrative. Shared by PQV and Player Profile. */
export function DecisionFitCard({ narrative }: { narrative: string }) {
  return (
    <section className="pqv-decision-fit">
      <span className="pqv-decision-fit-icon">
        <InsightGlyph />
      </span>
      <div className="pqv-decision-fit-copy">
        <h3>Decision Fit</h3>
        <p>{narrative}</p>
      </div>
    </section>
  );
}
