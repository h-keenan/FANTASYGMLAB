import { describe, expect, it } from "vitest";

import { ACCENT_BY_DESTINATION, accentFor, destinationId } from "./destinationAccents.generated";
import { pageTopicVar } from "./destinationAccent";
import { FEATURE_ITEMS } from "./featureCatalog";
import { FOUNDER_DESTINATION, useNavDestinations } from "./navDestinations";

describe("shared destination accents (nav / orb / catalog / app)", () => {
  it("gives every catalog item the shared accent, and every accent a catalog item", () => {
    for (const item of FEATURE_ITEMS) {
      expect(ACCENT_BY_DESTINATION[item.id], item.id).toBeDefined();
      expect(item.color, item.id).toBe(pageTopicVar(item.id));
    }
    for (const id of Object.keys(ACCENT_BY_DESTINATION)) {
      expect(FEATURE_ITEMS.some((i) => i.id === id), id).toBe(true);
    }
  });

  it("colors every nav row from the one topic map (lib/topicColors.ts), the same colour its icons wear inside the page", () => {
    const nav = useNavDestinations("L1", "X");
    const rows = [...nav.coreLeagueDestinations, ...nav.gmToolsDestinations, ...nav.generalDestinations];
    let checked = 0;
    for (const row of rows) {
      const id = row.key && ACCENT_BY_DESTINATION[row.key] ? row.key : destinationId(row.label);
      if (!ACCENT_BY_DESTINATION[id]) continue;
      checked += 1;
      expect(row.color, row.label).toBe(pageTopicVar(row.key ?? id));
    }
    expect(checked).toBeGreaterThan(10);
    expect(FOUNDER_DESTINATION.color).toBe("var(--color-diagnostic)");
  });

  it("falls back to accent for destinations with no entry", () => {
    expect(accentFor("Home")).toBe("accent");
  });
});
