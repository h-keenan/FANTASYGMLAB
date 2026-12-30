"use client";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueLeaderboard } from "@/components/SimLeagueRanks";

export default function Page() {
  return (
    <SimLeaguesGate>
      <SimLeagueLeaderboard />
    </SimLeaguesGate>
  );
}
