import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DATA_SOURCES_COPY } from "@/lib/dataSourcesCopy";

import { DataSourcesSection } from "./DataSourcesSection";

describe("DataSourcesSection", () => {
  it("lists every data type with its refresh cadence", () => {
    render(<DataSourcesSection />);
    for (const row of DATA_SOURCES_COPY.rows) {
      expect(screen.getByText(row.label)).toBeInTheDocument();
      expect(screen.getByText(row.cadence)).toBeInTheDocument();
    }
  });

  it("uses no em-dashes", () => {
    const all = JSON.stringify(DATA_SOURCES_COPY);
    expect(all).not.toMatch(/—|–/);
  });
});
