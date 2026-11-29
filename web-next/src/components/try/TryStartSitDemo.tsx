"use client";

import { SuggestedMoves } from "@/components/MatchupContent";
import { realStartSitMatchup, type RealStartSit } from "@/lib/tryExamples";
import { SAMPLE_START_SIT_MATCHUP } from "@/lib/sampleTryData";

/** The real "Suggested Moves" module (start X over Y, with the typical-week range) on one example move. */
export default function TryStartSitDemo({ real }: { real?: RealStartSit | null }) {
  if (!real) return <SuggestedMoves matchup={SAMPLE_START_SIT_MATCHUP} />;
  return (
    <div className="flex flex-col gap-3">
      <SuggestedMoves matchup={realStartSitMatchup(real)} />
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="try-matchup-note">
        {real.matchup_note}
      </p>
    </div>
  );
}
