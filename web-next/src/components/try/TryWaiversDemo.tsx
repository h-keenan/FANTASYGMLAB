"use client";

import { WaiversContent } from "@/components/WaiversContent";
import { realWaiversResponse, type RealWaiverAdd } from "@/lib/tryExamples";
import { SAMPLE_WAIVERS, TRY_LEAGUE_NAME } from "@/lib/sampleTryData";

/** The real waiver board on example data. */
export default function TryWaiversDemo({ real }: { real?: RealWaiverAdd[] | null }) {
  if (!real) return <WaiversContent leagueName={TRY_LEAGUE_NAME} data={SAMPLE_WAIVERS} />;
  return <WaiversContent leagueName="This week's trending adds" data={realWaiversResponse(real)} />;
}
