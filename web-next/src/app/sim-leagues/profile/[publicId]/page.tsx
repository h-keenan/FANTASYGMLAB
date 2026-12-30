"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueProfile } from "@/components/SimLeagueRanks";

export default function Page() {
  const params = useParams<{ publicId: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueProfile publicId={decodeURIComponent(params.publicId)} />
    </SimLeaguesGate>
  );
}
