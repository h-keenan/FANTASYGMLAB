/**
 * The thin progress bar of a step flow (welcome steps). `label` is the spoken position ("Step 2 of 5"); it is always in the page as text
 * for a screen reader. With a known `total` the bar is a `progressbar` and fills `value / total`; without one (the level question, before
 * the path is chosen) it shows a fixed early share and is only the plain "Step 2" text. Twin: mobile/src/components/StepProgress.tsx.
 */
export function StepProgress({ label, value, total }: { label: string; value: number; total: number | null }) {
  const share = total ? Math.min(1, value / total) : 0.2;
  return (
    <div
      className="step-progress"
      {...(total ? { role: "progressbar", "aria-label": label, "aria-valuemin": 1, "aria-valuemax": total, "aria-valuenow": value, "aria-valuetext": label } : null)}
    >
      <span className="step-progress__fill" style={{ transform: `scaleX(${share})` }} />
      {total ? null : <span className="sr-only">{label}</span>}
    </div>
  );
}
