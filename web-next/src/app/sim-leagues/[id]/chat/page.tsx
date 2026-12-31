"use client";

import { useParams } from "next/navigation";

import { SimLeagueChat } from "@/components/SimChat";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueChat id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
