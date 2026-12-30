"use client";

import { useParams } from "next/navigation";

import { SimLeagueCommissioner } from "@/components/SimCommissioner";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueCommissioner id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
