"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeaguePlayers } from "@/components/SimLeaguePlayers";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeaguePlayers id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
