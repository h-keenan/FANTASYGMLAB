"use client";

import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { SimLeaguesHome } from "@/components/SimLeaguesContent";

export default function SimLeaguesPage() {
  return (
    <SimLeaguesGate>
      <SimLeaguesHome />
    </SimLeaguesGate>
  );
}
