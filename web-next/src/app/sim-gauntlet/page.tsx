"use client";

import { SimGauntletPage } from "@/components/SimGauntlet";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  return (
    <SimLeaguesGate label="The Gauntlet" heading="Sign in to play The Gauntlet" note="Your entry and place follow your account.">
      <SimGauntletPage />
    </SimLeaguesGate>
  );
}
