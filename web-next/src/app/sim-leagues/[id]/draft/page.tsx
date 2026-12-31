"use client";

import { useParams } from "next/navigation";

import { SimLeagueDraft } from "@/components/SimLeagueDraft";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <SimLeaguesGate>
      <SimLeagueDraft id={decodeURIComponent(params.id)} />
    </SimLeaguesGate>
  );
}
