import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

import { resetPublicBillingBody } from "@/lib/publicBillingBody";
import { clearRequestCache } from "@/lib/requestCache";
import { resetSavedLeaguesCache } from "@/lib/savedLeaguesShare";

// How long findBy/waitFor keep looking. The default second is too short for the first render of a big page on a busy CI machine
// (its modules load then), which failed whichever test came first in a file. Nothing is asserted less: a missing element still fails.
configure({ asyncUtilTimeout: 3000 });

// Explicit unmount between tests: @testing-library/react's own auto-cleanup
// only self-registers when `afterEach` is a global, which this project's
// vitest config (no `test.globals: true`) doesn't provide — without this,
// a test file with more than one `render()` call leaks every previous
// render's DOM into the next test, breaking any `getByText` whose string
// appears in more than one fixture (first hit on MyTeamContent.test.tsx,
// which renders several times per file; DashboardContent.test.tsx just
// hadn't happened to collide yet).
afterEach(() => {
  cleanup();
  // Module-level read cache (lib/requestCache.ts): never let one test's fetch
  // results answer the next test's identical request.
  clearRequestCache();
  // Same for the shared saved-leagues and public billing-plans reads.
  resetSavedLeaguesCache();
  resetPublicBillingBody();
});
