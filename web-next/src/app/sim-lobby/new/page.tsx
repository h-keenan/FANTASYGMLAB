"use client";

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyCreate } from "@/components/SimLobbyContent";

export default function SimLobbyNewPage() {
  return (
    <SimLobbyGate>
      <SimLobbyCreate />
    </SimLobbyGate>
  );
}
