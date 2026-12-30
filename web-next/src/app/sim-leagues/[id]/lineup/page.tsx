"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueLineup } from "@/components/SimLeagueLineup";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueLineup id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
