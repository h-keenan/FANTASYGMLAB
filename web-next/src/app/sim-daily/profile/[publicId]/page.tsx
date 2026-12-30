"use client";

import { useParams } from "next/navigation";

import { DAILY_BOARD_PATH } from "@/components/SimDaily";
import { SimLeagueProfile } from "@/components/SimLeagueRanks";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

/** The same public profile, opened from the daily board: its own address, so Back returns to the daily board and not the ranked one. */
export default function Page() {
  const params = useParams<{ publicId: string }>();
  return (
    <SimLeaguesGate label="Daily Season" heading="Sign in to see the Daily Season" note="Your season and place follow your account.">
      <SimLeagueProfile publicId={decodeURIComponent(params.publicId)} boardHref={DAILY_BOARD_PATH} />
    </SimLeaguesGate>
  );
}
