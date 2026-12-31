"use client";

import { useParams } from "next/navigation";

import { SimLeagueTradesPage } from "@/components/SimLeagueGame";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueTradesPage id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
