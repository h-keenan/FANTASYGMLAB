"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueDetail } from "@/components/SimLeaguesContent";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueDetail id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
