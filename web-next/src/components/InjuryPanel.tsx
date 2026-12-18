"use client";

import { AccentCard } from "@/components/AccentCard";
import { Collapse } from "@/components/ui/Presence";
import type { InjuryPanelView } from "@/lib/injuryChip";

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm" data-testid={testId}>
      <dt style={{ color: "var(--color-text-muted)" }}>{label}</dt>
      <dd className="m-0 text-right font-bold">{value}</dd>
    </div>
  );
}

/**
 * The ONE injury panel of the Player quick view (replaces the black availability block and the "Injury history" card).
 * Opened by the InjuryChip (collapsed by default so the sheet stays short). Status, body part, expected return ("?"
 * when unknown, never invented), games missed by season, weeks we hold no snapshot for shown as unknown, and the latest
 * injury headline only when the server says it names this player. Neutral glass: red lives on the chip only.
 * Mobile twin: mobile/src/components/InjuryPanel.tsx.
 */
export function InjuryPanel({ view, open, id }: { view: InjuryPanelView; open: boolean; id: string }) {
  return (
    <Collapse open={open} id={id} testId="injury-panel">
      <AccentCard accent="var(--color-border-strong)" compact as="section">
        <dl className="m-0 flex flex-col gap-1">
          <Row label="Status" value={view.statusLabel} />
          {view.bodyPart ? <Row label="Body part" value={view.bodyPart} /> : null}
          {view.practice ? <Row label="Practice" value={view.practice} /> : null}
          <Row label="Expected return" value={view.expectedReturn} testId="injury-panel-return" />
        </dl>
        {view.report ? <p className="m-0 text-sm">{view.report}</p> : null}
        {view.currentSeasonLine ? (
          <p className="m-0 text-sm font-bold" data-testid="injury-panel-current">
            {view.currentSeasonLine}
          </p>
        ) : null}
        {view.unknownWeeksLine ? (
          <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="injury-panel-unknown">
            {view.unknownWeeksLine}
          </p>
        ) : null}
        {view.seasons.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-sm" aria-label="Games missed by season" data-testid="injury-panel-seasons">
            {view.seasons.map((season) => (
              <li key={season.key} className="flex items-baseline justify-between gap-3">
                <span>
                  {season.label}
                  {season.weeks ? <span className="text-xs" style={{ color: "var(--color-text-muted)" }}> · {season.weeks}</span> : null}
                </span>
                <span className="tabular-nums">{season.games}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {view.careerLine ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{view.careerLine}</p> : null}
        {view.news ? (
          <div data-testid="injury-panel-news" className="flex flex-col gap-0.5">
            <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>Latest injury news</span>
            {view.news.link ? (
              <a className="text-sm" href={view.news.link} target="_blank" rel="noopener noreferrer">{view.news.title}</a>
            ) : (
              <span className="text-sm">{view.news.title}</span>
            )}
          </div>
        ) : null}
        {view.method ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{view.method}</p> : null}
      </AccentCard>
    </Collapse>
  );
}
