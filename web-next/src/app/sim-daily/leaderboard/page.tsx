"use client";

import { SimDailyLeaderboard } from "@/components/SimDaily";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  return (
    <SimLeaguesGate label="Daily Season" heading="Sign in to see the Daily Season" note="Your season and place follow your account.">
      <SimDailyLeaderboard />
    </SimLeaguesGate>
  );
}
