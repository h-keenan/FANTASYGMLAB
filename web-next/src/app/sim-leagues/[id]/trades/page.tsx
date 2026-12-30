"use client";

import { useParams } from "next/navigation";

import { SimLeagueTrades } from "@/components/SimTrades";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueTrades id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
