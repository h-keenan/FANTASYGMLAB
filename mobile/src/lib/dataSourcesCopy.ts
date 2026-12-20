/**
 * The "Data sources and freshness" list on the methodology page. One pure module, byte-identical on web and mobile
 * (twin: mobile/src/lib/dataSourcesCopy.ts). Cadences restate the real schedules in modules/data_freshness.py (DATASETS and
 * the weekly_stats / college_prospects / adp_rookie_dynasty rows); change them there first, never here alone. `dataset` ties a
 * row to its live "as of" line (lib/dataFreshness.ts); rows without one have no honest timestamp to show.
 */
import type { FreshnessDataset } from "./dataFreshness";

export interface DataSourceRow {
  label: string;
  cadence: string;
  dataset?: FreshnessDataset;
}

export const DATA_SOURCES_COPY = {
  title: "Data sources and freshness",
  intro: "How often each kind of data refreshes, and when it last did. If a line says it may be behind, treat that number with care.",
  rows: [
    { label: "Dynasty values", cadence: "Refreshed every 6 hours.", dataset: "values" },
    { label: "Injury status", cadence: "Checked every 30 minutes, with a full rebuild every 6 hours.", dataset: "injuries" },
    { label: "Player stats", cadence: "Rebuilt when needed and kept for up to 12 hours in season.", dataset: "stats" },
    { label: "NFL schedule", cadence: "Pulled when needed and kept for a long stretch.", dataset: "schedule" },
    { label: "College prospects", cadence: "Weekly on Mondays, daily during the April and May draft window.", dataset: "prospects" },
    { label: "Rookie ADP", cadence: "Daily, and only while rookie drafts are being held.", dataset: "adp" },
  ] as readonly DataSourceRow[],
} as const;
