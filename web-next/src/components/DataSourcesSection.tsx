import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { DATA_SOURCES_COPY } from "@/lib/dataSourcesCopy";

/**
 * "Data sources and freshness" for the methodology page: each data type, how often it refreshes (lib/dataSourcesCopy.ts) and
 * its live "as of" line from the shared FreshnessLabel (silent when the report cannot say). Mobile twin: DataSourcesSection.tsx.
 */
export function DataSourcesSection() {
  return (
    <section className="flex flex-col gap-2" data-testid="data-sources">
      <h2 style={{ font: "var(--type-section-title)" }}>{DATA_SOURCES_COPY.title}</h2>
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{DATA_SOURCES_COPY.intro}</p>
      <ul className="flex flex-col gap-2">
        {DATA_SOURCES_COPY.rows.map((row) => (
          <li key={row.label} className="flex flex-col text-sm" style={{ color: "var(--color-text-secondary)" }}>
            <span style={{ color: "var(--color-text-primary)" }}>{row.label}</span>
            <span>{row.cadence}</span>
            {row.dataset ? <FreshnessLabel datasets={[row.dataset]} className="text-xs" /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
