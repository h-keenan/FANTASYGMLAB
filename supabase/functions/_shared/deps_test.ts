import { assertEquals } from "./assert.ts";

import { corsHeaders } from "./deps.ts";

const noEnv = () => undefined;

Deno.test("corsHeaders allows fantasydesk.app and the legacy domains without any env", () => {
  for (const origin of ["https://fantasydesk.app", "https://www.fantasydesk.app", "https://app.fantasygmlab.com", "https://fantasygmlab.com"]) {
    assertEquals(corsHeaders(noEnv, origin)["Access-Control-Allow-Origin"], origin);
  }
});

Deno.test("corsHeaders still rejects unknown origins", () => {
  assertEquals(corsHeaders(noEnv, "https://evil.example.com")["Access-Control-Allow-Origin"], undefined);
});
