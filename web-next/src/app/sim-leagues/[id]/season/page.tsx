"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueSeasonPage } from "@/components/SimLeagueGame";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueSeasonPage id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
