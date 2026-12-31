"use client";

import { useParams } from "next/navigation";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeagueFeedPage } from "@/components/SimLeagueGame";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueFeedPage id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
